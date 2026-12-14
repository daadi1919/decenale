import 'server-only';
/**
 * File de tâches persistante de l'espace client : transmissions aux partenaires, envois de
 * pièces et de réponses, synchronisations. Reprise après interruption (bail de verrouillage),
 * nouvelles tentatives sur erreur temporaire, aucune double transmission (clé de dédoublonnage
 * par opération, clé d'idempotence transmise si l'API la prévoit, arrêt en cas de doute).
 */
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  claimDocumentRequests,
  claimMessages,
  claims,
  clientAccounts,
  clientCompanyLinks,
  clientFiles,
  contractHistory,
  contracts,
  ecJobs,
  insuredCompanies,
  partnerExternalRefs,
  partnerFieldMappings,
  partners,
  partnerSyncStates,
  partnerTransmissions,
  type Claim,
  type Partner,
} from '@/lib/db/schema';
import { buildPayload, type FieldMapping } from './connectors/mapping';
import { getConnector, parseSync, partnerRuntime } from './connectors/registry';
import type { BinaryResult, ConnectorContext, OperationKey, OpInput, OpResult } from './connectors/types';
import type { StoredAnswer } from './questionnaire/types';
import { applyPartnerStatus, recordStatus } from './claims';
import { notifyClient } from './notify';
import { readFileContent, storeFile } from './storage';
import { ecLog, getEcSettings } from './server';
import { safeFilename, sniffMime } from './uploads';
import { FILE_FORMATS, TRANSMISSION_STATE_LABELS } from './config';

type Item = Record<string, unknown>;

export type JobType = 'transmit_claim' | 'upload_file' | 'send_message' | 'sync_claim' | 'sync_contracts';

export const JOB_LABELS: Record<string, string> = {
  transmit_claim: 'Transmission d’une déclaration',
  upload_file: 'Transmission d’une pièce',
  send_message: 'Transmission d’une réponse du client',
  sync_claim: 'Synchronisation d’un sinistre',
  sync_contracts: 'Synchronisation des contrats',
};

type Outcome = { status: 'done'; result?: Record<string, unknown> } | { status: 'retry'; error: string; delayMs?: number } | { status: 'failed'; error: string };

/* ───────────── File ───────────── */

export async function enqueueJob(type: JobType, payload: Record<string, unknown>, opts: { dedupKey?: string; claimId?: string | null; partnerId?: string | null; runAfter?: Date; createdById?: string | null } = {}) {
  const { technical } = await getEcSettings();
  const [row] = await db
    .insert(ecJobs)
    .values({ type, payload, dedupKey: opts.dedupKey ?? null, claimId: opts.claimId ?? null, partnerId: opts.partnerId ?? null, runAfter: opts.runAfter ?? new Date(), maxAttempts: technical.jobMaxAttempts, createdById: opts.createdById ?? null })
    .onConflictDoNothing()
    .returning({ id: ecJobs.id });
  return row?.id ?? null;
}

async function claimNextJob(workerId: string, onlyJobId?: string) {
  const rows = await db.execute(sql`
    update ec_jobs set status = 'running', locked_by = ${workerId}, locked_until = now() + interval '6 minutes', started_at = coalesce(started_at, now())
    where id = (
      select id from ec_jobs
      where ((status = 'queued' and run_after <= now()) or (status = 'running' and locked_until < now()))
      ${onlyJobId ? sql`and id = ${onlyJobId}` : sql``}
      order by run_after asc limit 1 for update skip locked
    ) returning id`);
  const id = (rows as unknown as { id: string }[])[0]?.id;
  if (!id) return null;
  const [job] = await db.select().from(ecJobs).where(eq(ecJobs.id, id));
  return job ?? null;
}

export async function runQueue(budgetMs: number, opts: { onlyJobId?: string; mode?: string } = {}): Promise<{ processed: number }> {
  const workerId = `${opts.mode ?? 'web'}:${hostname().slice(0, 30)}:${randomUUID().slice(0, 8)}`;
  const deadline = Date.now() + budgetMs;
  let processed = 0;
  while (Date.now() < deadline - 15_000) {
    const job = await claimNextJob(workerId, opts.onlyJobId);
    if (!job) break;
    processed++;
    let outcome: Outcome;
    try {
      outcome = await runJob(job.type as JobType, job.payload as Record<string, unknown>, job.id);
    } catch (err) {
      outcome = { status: 'retry', error: err instanceof Error ? err.message : String(err) };
    }
    const attempts = job.attempts + 1;
    const label = JOB_LABELS[job.type] ?? job.type;
    if (outcome.status === 'done') {
      await db.update(ecJobs).set({ status: 'succeeded', attempts, result: outcome.result ?? null, lastError: null, finishedAt: new Date(), lockedBy: null, lockedUntil: null }).where(eq(ecJobs.id, job.id));
    } else if (outcome.status === 'retry' && attempts < job.maxAttempts) {
      const delay = outcome.delayMs ?? Math.min(6 * 3600_000, 60_000 * 2 ** attempts);
      await db.update(ecJobs).set({ status: 'queued', attempts, lastError: outcome.error, runAfter: new Date(Date.now() + delay), lockedBy: null, lockedUntil: null }).where(eq(ecJobs.id, job.id));
      await ecLog('warning', 'job', `${label} : nouvelle tentative programmée`, { data: { error: outcome.error, attempts }, jobId: job.id, claimId: job.claimId, partnerId: job.partnerId });
    } else {
      await db.update(ecJobs).set({ status: 'failed', attempts, lastError: outcome.error, finishedAt: new Date(), lockedBy: null, lockedUntil: null }).where(eq(ecJobs.id, job.id));
      await ecLog('error', 'job', `${label} : échec`, { data: { error: outcome.error, attempts }, jobId: job.id, claimId: job.claimId, partnerId: job.partnerId });
      await onJobExhausted(job.type as JobType, job.payload as Record<string, unknown>, outcome.error);
    }
    if (opts.onlyJobId) break;
  }
  return { processed };
}

/** Planifie les synchronisations selon les fréquences saisies par l'administrateur, puis traite la file. */
export async function tick(budgetMs: number, mode = 'tick') {
  const scheduled = await scheduleSyncs();
  const { processed } = await runQueue(budgetMs, { mode });
  return { scheduled, processed };
}

async function onJobExhausted(type: JobType, payload: Record<string, unknown>, error: string) {
  if (type === 'transmit_claim' && typeof payload.claimId === 'string') {
    const [c] = await db.select().from(claims).where(eq(claims.id, payload.claimId));
    if (c && c.transmissionState !== 'confirmed' && c.transmissionState !== 'uncertain' && c.transmissionState !== 'failed') await setTransmission(c, 'failed', `Échec après plusieurs tentatives : ${error}`);
  }
}

async function runJob(type: JobType, payload: Record<string, unknown>, jobId: string): Promise<Outcome> {
  switch (type) {
    case 'transmit_claim':
      return transmitClaim(String(payload.claimId), Boolean(payload.force), jobId);
    case 'upload_file':
      return uploadFile(String(payload.fileId));
    case 'send_message':
      return sendMessage(String(payload.messageId));
    case 'sync_claim':
      return syncClaim(String(payload.claimId));
    case 'sync_contracts':
      return syncContracts(String(payload.partnerId), payload.refId ? String(payload.refId) : null);
    default:
      return { status: 'failed', error: `Type de tâche inconnu : ${String(type)}` };
  }
}

/* ───────────── Appels aux connecteurs ───────────── */

async function connectorCtx(): Promise<ConnectorContext> {
  const { technical } = await getEcSettings();
  return { fetchImpl: fetch, timeoutMs: technical.httpTimeoutSeconds * 1000 };
}

export async function loadPartner(id: string | null): Promise<Partner | null> {
  if (!id) return null;
  const [p] = await db.select().from(partners).where(eq(partners.id, id));
  return p ?? null;
}

export async function callPartner(p: Partner, op: OperationKey, input: OpInput, opts: { allowInactive?: boolean } = {}): Promise<OpResult<unknown>> {
  // Seul le test de connexion peut viser un partenaire encore inactif (configuration en cours).
  if (!p.active && !(opts.allowInactive && op === 'test')) return { ok: false, kind: 'unsupported', error: 'Partenaire désactivé.' };
  const connector = getConnector(p.connector);
  const rt = partnerRuntime(p);
  if (!connector.supports(rt, op)) return { ok: false, kind: 'unsupported', error: 'Opération non disponible pour ce partenaire.' };
  return connector.execute(await connectorCtx(), rt, op, input);
}

export function supportsOp(p: Partner | null | undefined, op: OperationKey): boolean {
  return Boolean(p?.active && getConnector(p.connector).supports(partnerRuntime(p), op));
}

async function mappingsFor(partnerId: string, operation: OperationKey, questionnaireId: string | null): Promise<FieldMapping[]> {
  const rows = await db
    .select()
    .from(partnerFieldMappings)
    .where(
      and(
        eq(partnerFieldMappings.partnerId, partnerId),
        eq(partnerFieldMappings.operation, operation),
        questionnaireId ? or(isNull(partnerFieldMappings.questionnaireId), eq(partnerFieldMappings.questionnaireId, questionnaireId)) : isNull(partnerFieldMappings.questionnaireId),
      ),
    )
    .orderBy(asc(partnerFieldMappings.position));
  return rows as unknown as FieldMapping[];
}

async function externalRef(partnerId: string, clientId: string | null, companyId: string | null) {
  const rows = await db.select().from(partnerExternalRefs).where(eq(partnerExternalRefs.partnerId, partnerId));
  return {
    client: rows.find((r) => clientId && r.clientId === clientId)?.externalId ?? null,
    company: rows.find((r) => companyId && r.companyId === companyId)?.externalId ?? null,
  };
}

/** Données d'un sinistre pour les correspondances de champs et les variables d'URL. */
async function claimSources(c: Claim) {
  const [client] = await db.select().from(clientAccounts).where(eq(clientAccounts.id, c.clientId));
  const [company] = c.companyId ? await db.select().from(insuredCompanies).where(eq(insuredCompanies.id, c.companyId)) : [];
  const [contract] = c.contractId ? await db.select().from(contracts).where(eq(contracts.id, c.contractId)) : [];
  const refs = c.partnerId ? await externalRef(c.partnerId, c.clientId, c.companyId) : { client: null, company: null };
  const snapshot = (c.validatedSnapshot ?? {}) as { answers?: { key: string; value: unknown; skipped?: boolean }[] };
  const answers: Record<string, StoredAnswer> = Object.fromEntries((snapshot.answers ?? []).map((a) => [a.key, { value: a.value, skipped: a.skipped }]));
  const vars: Record<string, string | null> = {
    'client.externalId': refs.client,
    'company.externalId': refs.company,
    'company.siren': company?.siren ?? null,
    'contract.externalId': contract?.externalId ?? null,
    'contract.number': contract?.number ?? null,
    'claim.externalId': c.externalClaimId,
    'claim.reference': c.reference,
    'claim.idempotencyKey': c.idempotencyKey,
  };
  return {
    vars,
    sources: {
      answers,
      claim: { reference: c.reference, occurredOn: c.occurredOn, summary: c.summary, location: c.location, estimatedAmount: c.estimatedAmount, validatedAt: c.validatedAt?.toISOString() ?? null, idempotencyKey: c.idempotencyKey, externalId: c.externalClaimId },
      contract: contract ? { number: contract.number, externalId: contract.externalId, insurerName: contract.insurerName, productLabel: contract.productLabel, contractType: contract.contractType, effectiveDate: contract.effectiveDate, expiryDate: contract.expiryDate } : {},
      client: client ? { email: client.email, firstName: client.firstName, lastName: client.lastName, phone: client.phone, externalId: refs.client } : {},
      company: company ? { name: company.name, siren: company.siren, siret: company.siret, address: company.address, postalCode: company.postalCode, city: company.city, externalId: refs.company } : {},
    } as Record<string, unknown>,
  };
}

/** Réserve une opération ; refuse si elle est déjà confirmée ou à vérifier (sauf relance forcée). */
async function reserveTransmission(dedupKey: string, base: { partnerId: string; claimId: string | null; operation: string }, force: boolean) {
  const [existing] = await db.select().from(partnerTransmissions).where(eq(partnerTransmissions.dedupKey, dedupKey));
  if (existing?.status === 'confirmed') return { skip: 'already' as const, row: existing };
  if (existing?.status === 'uncertain' && !force) return { skip: 'uncertain' as const, row: existing };
  if (existing?.status === 'sending' && !force) return { skip: 'busy' as const, row: existing };
  if (existing) {
    const [row] = await db.update(partnerTransmissions).set({ status: 'sending', attempts: existing.attempts + 1, error: null }).where(eq(partnerTransmissions.id, existing.id)).returning();
    return { skip: null, row: row! };
  }
  const [row] = await db.insert(partnerTransmissions).values({ ...base, dedupKey, status: 'sending', attempts: 1 }).onConflictDoNothing().returning();
  if (!row) return { skip: 'busy' as const, row: null };
  return { skip: null, row };
}

async function finishTransmission(id: string, status: string, res: OpResult<unknown>, extra: { externalId?: string | null; payload?: unknown } = {}) {
  await db
    .update(partnerTransmissions)
    .set({
      status,
      responseStatus: res.status ?? null,
      response: (res.raw ?? (res.ok ? null : { error: res.error })) as Record<string, unknown> | null,
      request: { ...(res.request ?? {}), payload: extra.payload ?? null } as Record<string, unknown>,
      externalId: extra.externalId ?? null,
      error: res.ok ? null : res.error,
      finishedAt: new Date(),
    })
    .where(eq(partnerTransmissions.id, id));
}

async function setTransmission(c: Claim, state: Claim['transmissionState'], error: string | null) {
  if (c.transmissionState === state && c.transmissionError === error) return;
  await db.update(claims).set({ transmissionState: state, transmissionError: error, lastActivityAt: new Date() }).where(eq(claims.id, c.id));
  if (c.transmissionState !== state) await recordStatus(c.id, 'transmission', c.transmissionState, state, error ?? TRANSMISSION_STATE_LABELS[state], 'system');
  if ((state === 'failed' || state === 'uncertain') && c.transmissionState !== 'failed' && c.transmissionState !== 'uncertain') {
    await notifyClient(c.clientId, 'transmission_error', { reference: c.reference }, { claimId: c.id, link: `/espace-client/sinistres/${c.id}` });
  }
}

const str = (v: unknown) => (v === undefined || v === null || v === '' ? null : String(v));

/* ───────────── Transmission d'une déclaration ───────────── */

async function transmitClaim(claimId: string, force: boolean, jobId: string): Promise<Outcome> {
  const [c] = await db.select().from(claims).where(eq(claims.id, claimId));
  if (!c) return { status: 'failed', error: 'Déclaration introuvable.' };
  if (c.declarationState !== 'validated') return { status: 'failed', error: 'Seule une déclaration validée peut être transmise.' };
  if (c.transmissionState === 'confirmed') return { status: 'done', result: { already: true } };
  const p = await loadPartner(c.partnerId);
  if (!p || !supportsOp(p, 'submit_claim')) {
    await setTransmission(c, 'manual', 'Aucune transmission automatique disponible : traitement par le cabinet.');
    return { status: 'done', result: { manual: true } };
  }
  const { vars, sources } = await claimSources(c);
  const mappings = await mappingsFor(p.id, 'submit_claim', c.questionnaireId);
  if (!mappings.length) {
    await setTransmission(c, 'failed', 'Aucune correspondance de champs n’est configurée pour la déclaration chez ce partenaire.');
    return { status: 'failed', error: 'Correspondances absentes.' };
  }
  const { payload, missing } = buildPayload(mappings, sources as never);
  if (missing.length) {
    await setTransmission(c, 'failed', `Champs obligatoires sans valeur : ${missing.join(', ')}.`);
    return { status: 'failed', error: `Champs manquants : ${missing.join(', ')}` };
  }
  const reservation = await reserveTransmission(`submit_claim:${c.id}`, { partnerId: p.id, claimId: c.id, operation: 'submit_claim' }, force);
  if (reservation.skip === 'already') return { status: 'done', result: { already: true } };
  if (reservation.skip === 'uncertain') {
    await setTransmission(c, 'uncertain', 'Transmission précédente sans confirmation : vérification auprès du partenaire requise avant toute relance.');
    return { status: 'failed', error: 'Transmission à vérifier.' };
  }
  if (reservation.skip === 'busy' || !reservation.row) return { status: 'retry', error: 'Transmission déjà en cours.', delayMs: 10 * 60_000 };
  await setTransmission(c, 'sending', null);

  const res = await callPartner(p, 'submit_claim', { vars, body: payload, idempotencyKey: c.idempotencyKey ?? undefined });
  if (res.ok) {
    const data = (res.data ?? {}) as Item;
    const externalId = str(data.externalId);
    await finishTransmission(reservation.row.id, 'confirmed', res, { externalId, payload });
    const [fresh] = await db
      .update(claims)
      .set({ transmissionState: 'confirmed', transmissionError: null, externalClaimId: externalId ?? c.externalClaimId, lastActivityAt: new Date() })
      .where(eq(claims.id, c.id))
      .returning();
    await recordStatus(c.id, 'transmission', 'sending', 'confirmed', `Réception confirmée par ${p.name}${externalId ? ` (dossier ${externalId})` : ''}`, 'partner');
    await db.insert(claimMessages).values({ claimId: c.id, author: 'system', kind: 'confirmation', body: `${p.name} a confirmé la réception de la déclaration${externalId ? ` (numéro de dossier : ${externalId})` : ''}.` });
    await notifyClient(c.clientId, 'transmission_confirmed', { reference: c.reference }, { claimId: c.id, link: `/espace-client/sinistres/${c.id}` });
    if (data.statusCode || data.statusLabel) await applyPartnerStatus(fresh!, str(data.statusCode), str(data.statusLabel));
    // Pièces de la déclaration : transmises si l'opération existe, sinon traitées par le cabinet.
    const files = await db.select().from(clientFiles).where(and(eq(clientFiles.claimId, c.id), isNull(clientFiles.deletedAt), eq(clientFiles.partnerDelivery, 'none')));
    await queueFileUploads(fresh!, p, files.map((f) => f.id));
    await ecLog('info', 'transmission', `Déclaration ${c.reference} transmise à ${p.name}`, { claimId: c.id, partnerId: p.id, jobId });
    return { status: 'done', result: { externalId } };
  }
  if (res.kind === 'temporary') {
    await finishTransmission(reservation.row.id, 'failed', res, { payload });
    await setTransmission(c, 'pending', `Erreur temporaire : ${res.error} Nouvelle tentative programmée.`);
    return { status: 'retry', error: res.error, delayMs: res.retryAfterMs };
  }
  if (res.kind === 'uncertain') {
    await finishTransmission(reservation.row.id, 'uncertain', res, { payload });
    await setTransmission(c, 'uncertain', `${res.error} La réception n’est pas confirmée : vérification requise avant toute relance.`);
    await ecLog('error', 'transmission', `Déclaration ${c.reference} : transmission à vérifier`, { claimId: c.id, partnerId: p.id, jobId, data: { error: res.error } });
    return { status: 'failed', error: res.error };
  }
  await finishTransmission(reservation.row.id, 'failed', res, { payload });
  await setTransmission(c, 'failed', res.error);
  await ecLog('error', 'transmission', `Déclaration ${c.reference} : transmission refusée`, { claimId: c.id, partnerId: p.id, jobId, data: { error: res.error, status: res.status } });
  return { status: 'failed', error: res.error };
}

/* ───────────── Pièces et réponses ───────────── */

async function uploadFile(fileId: string): Promise<Outcome> {
  const [f] = await db.select().from(clientFiles).where(eq(clientFiles.id, fileId));
  if (!f?.claimId) return { status: 'failed', error: 'Fichier introuvable.' };
  if (f.partnerDelivery === 'sent') return { status: 'done', result: { already: true } };
  const [c] = await db.select().from(claims).where(eq(claims.id, f.claimId));
  const p = await loadPartner(c?.partnerId ?? null);
  if (!c || !p || !supportsOp(p, 'upload_claim_file')) {
    await db.update(clientFiles).set({ partnerDelivery: 'unsupported' }).where(eq(clientFiles.id, f.id));
    return { status: 'done', result: { unsupported: true } };
  }
  if (c.transmissionState !== 'confirmed') return { status: 'retry', error: 'Déclaration non encore confirmée par le partenaire.', delayMs: 15 * 60_000 };
  const data = await readFileContent(f);
  if (!data) return { status: 'failed', error: 'Contenu du fichier introuvable.' };
  const { vars, sources } = await claimSources(c);
  const { payload, missing } = buildPayload(await mappingsFor(p.id, 'upload_claim_file', c.questionnaireId), { ...sources, message: { filename: f.filename, contentType: f.contentType, title: f.title ?? f.filename } } as never);
  if (missing.length) {
    await db.update(clientFiles).set({ partnerDelivery: 'failed', partnerDeliveryError: `Champs manquants : ${missing.join(', ')}` }).where(eq(clientFiles.id, f.id));
    return { status: 'failed', error: `Champs manquants : ${missing.join(', ')}` };
  }
  const reservation = await reserveTransmission(`upload:${f.id}`, { partnerId: p.id, claimId: c.id, operation: 'upload_claim_file' }, false);
  if (reservation.skip === 'already') return { status: 'done' };
  if (reservation.skip || !reservation.row) {
    await db.update(clientFiles).set({ partnerDelivery: 'failed', partnerDeliveryError: 'Envoi précédent sans confirmation : à vérifier.' }).where(eq(clientFiles.id, f.id));
    return { status: 'failed', error: 'Envoi à vérifier.' };
  }
  const res = await callPartner(p, 'upload_claim_file', {
    vars: { ...vars, 'file.filename': f.filename },
    body: payload,
    file: { filename: f.filename, contentType: f.contentType, data },
    idempotencyKey: c.idempotencyKey ? `${c.idempotencyKey}:${f.id}` : undefined,
  });
  if (res.ok) {
    const externalId = str(((res.data ?? {}) as Item).externalId);
    await finishTransmission(reservation.row.id, 'confirmed', res, { externalId });
    await db.update(clientFiles).set({ partnerDelivery: 'sent', partnerDeliveryError: null, externalId: externalId ?? f.externalId }).where(eq(clientFiles.id, f.id));
    if (f.documentRequestId) await db.update(claimDocumentRequests).set({ status: 'transmitted', transmittedAt: new Date(), transmissionError: null }).where(eq(claimDocumentRequests.id, f.documentRequestId));
    return { status: 'done', result: { externalId } };
  }
  await finishTransmission(reservation.row.id, res.kind === 'uncertain' ? 'uncertain' : 'failed', res);
  await db.update(clientFiles).set({ partnerDelivery: res.kind === 'temporary' ? 'pending' : 'failed', partnerDeliveryError: res.error }).where(eq(clientFiles.id, f.id));
  if (f.documentRequestId && res.kind !== 'temporary') await db.update(claimDocumentRequests).set({ transmissionError: res.error }).where(eq(claimDocumentRequests.id, f.documentRequestId));
  return res.kind === 'temporary' ? { status: 'retry', error: res.error, delayMs: res.retryAfterMs } : { status: 'failed', error: res.error };
}

async function sendMessage(messageId: string): Promise<Outcome> {
  const [m] = await db.select().from(claimMessages).where(eq(claimMessages.id, messageId));
  if (!m) return { status: 'failed', error: 'Message introuvable.' };
  if (m.partnerDelivery === 'sent') return { status: 'done' };
  const [c] = await db.select().from(claims).where(eq(claims.id, m.claimId));
  const p = await loadPartner(c?.partnerId ?? null);
  if (!c || !p || !supportsOp(p, 'send_claim_message')) {
    await db.update(claimMessages).set({ partnerDelivery: 'unsupported' }).where(eq(claimMessages.id, m.id));
    return { status: 'done', result: { unsupported: true } };
  }
  if (c.transmissionState !== 'confirmed') return { status: 'retry', error: 'Déclaration non encore confirmée par le partenaire.', delayMs: 15 * 60_000 };
  const { vars, sources } = await claimSources(c);
  const { payload, missing } = buildPayload(await mappingsFor(p.id, 'send_claim_message', c.questionnaireId), { ...sources, message: { body: m.body } } as never);
  if (missing.length) {
    await db.update(claimMessages).set({ partnerDelivery: 'failed', partnerDeliveryError: `Champs manquants : ${missing.join(', ')}` }).where(eq(claimMessages.id, m.id));
    return { status: 'failed', error: 'Champs manquants.' };
  }
  const reservation = await reserveTransmission(`message:${m.id}`, { partnerId: p.id, claimId: c.id, operation: 'send_claim_message' }, false);
  if (reservation.skip === 'already') return { status: 'done' };
  if (reservation.skip || !reservation.row) {
    await db.update(claimMessages).set({ partnerDelivery: 'failed', partnerDeliveryError: 'Envoi précédent sans confirmation : à vérifier.' }).where(eq(claimMessages.id, m.id));
    return { status: 'failed', error: 'Envoi à vérifier.' };
  }
  const res = await callPartner(p, 'send_claim_message', { vars, body: payload, idempotencyKey: c.idempotencyKey ? `${c.idempotencyKey}:${m.id}` : undefined });
  if (res.ok) {
    const externalId = str(((res.data ?? {}) as Item).externalId);
    await finishTransmission(reservation.row.id, 'confirmed', res, { externalId });
    await db.update(claimMessages).set({ partnerDelivery: 'sent', partnerDeliveryError: null, externalId: externalId ?? m.externalId }).where(eq(claimMessages.id, m.id));
    return { status: 'done' };
  }
  await finishTransmission(reservation.row.id, res.kind === 'uncertain' ? 'uncertain' : 'failed', res);
  await db.update(claimMessages).set({ partnerDelivery: res.kind === 'temporary' ? 'pending' : 'failed', partnerDeliveryError: res.error }).where(eq(claimMessages.id, m.id));
  return res.kind === 'temporary' ? { status: 'retry', error: res.error, delayMs: res.retryAfterMs } : { status: 'failed', error: res.error };
}

/* ───────────── Synchronisations ───────────── */

export const PARTNER_INFO_LABELS: Record<string, string> = { expertise: 'Expertise', decision: 'Décision', indemnity: 'Indemnisation', closure: 'Clôture' };

async function syncClaim(claimId: string): Promise<Outcome> {
  const [c] = await db.select().from(claims).where(eq(claims.id, claimId));
  if (!c) return { status: 'failed', error: 'Sinistre introuvable.' };
  const p = await loadPartner(c.partnerId);
  if (!p) return { status: 'done', result: { skipped: 'sans partenaire' } };
  if (!c.externalClaimId) return { status: 'done', result: { skipped: 'numéro de dossier du partenaire inconnu' } };
  const { vars } = await claimSources(c);
  const result: Record<string, unknown> = {};

  if (supportsOp(p, 'get_claim')) {
    const res = await callPartner(p, 'get_claim', { vars });
    if (!res.ok) return res.kind === 'temporary' ? { status: 'retry', error: res.error, delayMs: res.retryAfterMs } : { status: 'failed', error: res.error };
    const d = (res.data ?? {}) as Item;
    const info: Record<string, unknown> = {};
    for (const k of Object.keys(PARTNER_INFO_LABELS)) if (d[k] !== undefined && d[k] !== null && d[k] !== '') info[k] = d[k];
    const previous = (c.partnerData ?? {}) as Record<string, unknown>;
    const changedInfo = Object.keys(info).filter((k) => JSON.stringify(info[k]) !== JSON.stringify(previous[k]));
    if (changedInfo.length) {
      await db.update(claims).set({ partnerData: { ...previous, ...info, receivedAt: new Date().toISOString() } }).where(eq(claims.id, c.id));
      await db.insert(claimMessages).values({ claimId: c.id, author: 'partner', kind: 'message', body: `Information communiquée par ${p.name} : ${changedInfo.map((k) => PARTNER_INFO_LABELS[k]).join(', ')} (voir le détail du dossier).` });
      await notifyClient(c.clientId, 'partner_response', { reference: c.reference }, { claimId: c.id, link: `/espace-client/sinistres/${c.id}` });
    }
    const closedFlag = d.closed === true || d.closed === 'true';
    await applyPartnerStatus(c, str(d.statusCode), str(d.statusLabel), closedFlag);
    result.status = d.statusCode ?? d.statusLabel ?? null;
  }

  if (supportsOp(p, 'list_claim_messages')) {
    const res = await callPartner(p, 'list_claim_messages', { vars });
    if (res.ok) {
      let added = 0;
      for (const m of ((res.data ?? []) as Item[])) {
        if (!m.externalId || !m.body) continue;
        const [row] = await db
          .insert(claimMessages)
          .values({ claimId: c.id, author: 'partner', kind: 'message', body: String(m.body).slice(0, 20000), externalId: String(m.externalId) })
          .onConflictDoNothing()
          .returning({ id: claimMessages.id });
        if (row) added++;
      }
      if (added) await notifyClient(c.clientId, 'new_message', { reference: c.reference }, { claimId: c.id, link: `/espace-client/sinistres/${c.id}` });
      result.messages = added;
    }
  }

  if (supportsOp(p, 'list_document_requests')) {
    const res = await callPartner(p, 'list_document_requests', { vars });
    if (res.ok) {
      let added = 0;
      for (const r of ((res.data ?? []) as Item[])) {
        if (!r.externalId || !r.title) continue;
        const [known] = await db.select({ id: claimDocumentRequests.id }).from(claimDocumentRequests).where(and(eq(claimDocumentRequests.claimId, c.id), eq(claimDocumentRequests.externalId, String(r.externalId))));
        if (known) continue;
        const [row] = await db
          .insert(claimDocumentRequests)
          .values({ claimId: c.id, title: String(r.title).slice(0, 300), description: str(r.description)?.slice(0, 5000) ?? null, origin: 'partner', externalId: String(r.externalId) })
          .returning({ id: claimDocumentRequests.id });
        added++;
        await db.insert(claimMessages).values({ claimId: c.id, author: 'partner', kind: 'document_request', body: `Document demandé par ${p.name} : ${String(r.title)}`, documentRequestId: row!.id });
      }
      if (added) await notifyClient(c.clientId, 'document_requested', { reference: c.reference }, { claimId: c.id, link: `/espace-client/sinistres/${c.id}` });
      result.documentRequests = added;
    }
  }
  await db.update(claims).set({ lastSyncedAt: new Date() }).where(eq(claims.id, c.id));
  return { status: 'done', result };
}

const asDate = (v: unknown): string | null => {
  if (typeof v !== 'string' || !v) return null;
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(v);
  if (iso) return iso[1]!;
  const fr = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  return fr ? `${fr[3]}-${fr[2]}-${fr[1]}` : null;
};

async function syncContracts(partnerId: string, refId: string | null): Promise<Outcome> {
  const p = await loadPartner(partnerId);
  if (!p || !supportsOp(p, 'list_contracts')) return { status: 'done', result: { skipped: 'opération non disponible' } };
  const refs = await db
    .select()
    .from(partnerExternalRefs)
    .where(refId ? and(eq(partnerExternalRefs.partnerId, partnerId), eq(partnerExternalRefs.id, refId)) : eq(partnerExternalRefs.partnerId, partnerId));
  let upserted = 0;
  let documents = 0;
  for (const ref of refs) {
    let companyId = ref.companyId;
    if (!companyId && ref.clientId) {
      const links = await db.select({ id: clientCompanyLinks.companyId }).from(clientCompanyLinks).where(eq(clientCompanyLinks.clientId, ref.clientId));
      if (links.length === 1) companyId = links[0]!.id;
    }
    const [company] = companyId ? await db.select().from(insuredCompanies).where(eq(insuredCompanies.id, companyId)) : [];
    if (!company) {
      await ecLog('warning', 'sync', `Référence ${ref.externalId} : aucune entreprise assurée rattachée sans ambiguïté, contrats ignorés`, { partnerId });
      continue;
    }
    const vars = { 'client.externalId': ref.clientId ? ref.externalId : null, 'company.externalId': ref.companyId ? ref.externalId : null, 'company.siren': company.siren };
    const res = await callPartner(p, 'list_contracts', { vars });
    if (!res.ok) {
      if (res.kind === 'temporary') return { status: 'retry', error: res.error, delayMs: res.retryAfterMs };
      await ecLog('error', 'sync', `Contrats de ${company.name} : ${res.error}`, { partnerId });
      continue;
    }
    for (const item of ((res.data ?? []) as Item[])) {
      if (!item.externalId) continue;
      const values = {
        number: str(item.number),
        status: str(item.status),
        insurerName: str(item.insurerName),
        productLabel: str(item.productLabel),
        contractType: str(item.contractType),
        effectiveDate: asDate(item.effectiveDate),
        expiryDate: asDate(item.expiryDate),
        activities: Array.isArray(item.activities) ? item.activities.map(String) : typeof item.activities === 'string' ? [item.activities] : [],
        guarantees: Array.isArray(item.guarantees) ? (item.guarantees as { label: string; ceiling?: string | null; deductible?: string | null }[]) : [],
      };
      const [existing] = await db.select().from(contracts).where(and(eq(contracts.partnerId, p.id), eq(contracts.externalId, String(item.externalId))));
      let contractId: string;
      if (existing) {
        const changes: Record<string, { from: unknown; to: unknown }> = {};
        for (const [k, v] of Object.entries(values)) {
          const before = (existing as unknown as Record<string, unknown>)[k];
          if (JSON.stringify(before ?? null) !== JSON.stringify(v ?? null)) changes[k] = { from: before ?? null, to: v };
        }
        await db.update(contracts).set({ ...values, raw: item, lastSyncedAt: new Date(), updatedAt: new Date() }).where(eq(contracts.id, existing.id));
        if (Object.keys(changes).length) await db.insert(contractHistory).values({ contractId: existing.id, source: 'partner', changes });
        contractId = existing.id;
      } else {
        const [row] = await db
          .insert(contracts)
          .values({ ...values, companyId: company.id, clientId: ref.clientId, partnerId: p.id, externalId: String(item.externalId), raw: item, source: 'partner', lastSyncedAt: new Date() })
          .returning({ id: contracts.id });
        contractId = row!.id;
        await db.insert(contractHistory).values({ contractId, source: 'partner', changes: { created: { from: null, to: String(item.externalId) } } });
      }
      upserted++;
      documents += await syncContractDocuments(p, contractId, String(item.externalId), company.id, ref.clientId);
    }
  }
  await db
    .insert(partnerSyncStates)
    .values({ partnerId, scope: 'contracts', lastRunAt: new Date(), lastSuccessAt: new Date(), lastError: null })
    .onConflictDoUpdate({ target: [partnerSyncStates.partnerId, partnerSyncStates.scope], set: { lastRunAt: new Date(), lastSuccessAt: new Date(), lastError: null } });
  return { status: 'done', result: { contracts: upserted, documents } };
}

async function syncContractDocuments(p: Partner, contractId: string, externalContractId: string, companyId: string, clientId: string | null): Promise<number> {
  if (!supportsOp(p, 'list_contract_documents')) return 0;
  const res = await callPartner(p, 'list_contract_documents', { vars: { 'contract.externalId': externalContractId } });
  if (!res.ok) return 0;
  let added = 0;
  for (const d of ((res.data ?? []) as Item[])) {
    if (!d.externalId) continue;
    const [known] = await db.select({ id: clientFiles.id }).from(clientFiles).where(and(eq(clientFiles.contractId, contractId), eq(clientFiles.externalId, String(d.externalId))));
    if (known) continue;
    if (!supportsOp(p, 'download_document')) {
      await ecLog('warning', 'sync', `Document ${String(d.externalId)} listé mais non téléchargeable (opération non configurée)`, { partnerId: p.id });
      continue;
    }
    const dl = await callPartner(p, 'download_document', { vars: { 'contract.externalId': externalContractId, 'document.externalId': String(d.externalId), 'document.url': str(d.url) } });
    if (!dl.ok) {
      await ecLog('warning', 'sync', `Téléchargement du document ${String(d.externalId)} impossible : ${dl.error}`, { partnerId: p.id });
      continue;
    }
    const bin = dl.data as BinaryResult;
    const name = String(d.filename ?? bin.filename ?? d.title ?? 'document');
    const mime = sniffMime(bin.data, name) ?? bin.contentType ?? 'application/octet-stream';
    const ext = FILE_FORMATS.find((f) => f.mime === mime)?.ext ?? 'bin';
    await storeFile(
      {
        kind: d.isAttestation ? 'attestation' : 'contract_document',
        clientId,
        companyId,
        contractId,
        title: str(d.title),
        filename: safeFilename(name, ext),
        contentType: mime,
        uploadedBy: 'partner',
        visibleToClient: true,
        externalId: String(d.externalId),
        validFrom: asDate(d.validFrom),
        validUntil: asDate(d.validUntil),
      },
      bin.data,
    );
    added++;
  }
  return added;
}

/** Programme les synchronisations dues (fréquences saisies par l'administrateur, aucune par défaut). */
async function scheduleSyncs(): Promise<number> {
  const list = await db.select().from(partners).where(eq(partners.active, true));
  let n = 0;
  const now = new Date();
  for (const p of list) {
    const sync = parseSync(p);
    const scopes: ['claims' | 'contracts', number][] = [
      ['claims', sync.claimsEveryMinutes],
      ['contracts', sync.contractsEveryMinutes],
    ];
    for (const [scope, minutes] of scopes) {
      if (!minutes) continue;
      const [st] = await db.select().from(partnerSyncStates).where(and(eq(partnerSyncStates.partnerId, p.id), eq(partnerSyncStates.scope, scope)));
      if (st?.nextRunAt && st.nextRunAt > now) continue;
      if (scope === 'claims' && supportsOp(p, 'get_claim')) {
        const open = await db
          .select({ id: claims.id })
          .from(claims)
          .where(and(eq(claims.partnerId, p.id), isNotNull(claims.externalClaimId), isNull(claims.closedAt), eq(claims.declarationState, 'validated')));
        for (const c of open) if (await enqueueJob('sync_claim', { claimId: c.id }, { dedupKey: `sync_claim:${c.id}`, claimId: c.id, partnerId: p.id })) n++;
      }
      if (scope === 'contracts' && supportsOp(p, 'list_contracts')) {
        if (await enqueueJob('sync_contracts', { partnerId: p.id }, { dedupKey: `sync_contracts:${p.id}`, partnerId: p.id })) n++;
      }
      const next = new Date(now.getTime() + minutes * 60_000);
      await db
        .insert(partnerSyncStates)
        .values({ partnerId: p.id, scope, lastRunAt: now, nextRunAt: next })
        .onConflictDoUpdate({ target: [partnerSyncStates.partnerId, partnerSyncStates.scope], set: { lastRunAt: now, nextRunAt: next } });
    }
  }
  return n;
}

/* ───────────── Échanges après déclaration ───────────── */

/** Pièces transmises au partenaire si l'opération existe et que la déclaration est confirmée. */
export async function queueFileUploads(c: Claim, p: Partner | null, fileIds: string[]) {
  if (!fileIds.length) return;
  const can = supportsOp(p, 'upload_claim_file') && c.transmissionState === 'confirmed';
  await db.update(clientFiles).set({ partnerDelivery: can ? 'pending' : 'unsupported' }).where(and(inArray(clientFiles.id, fileIds), eq(clientFiles.claimId, c.id)));
  if (can) for (const id of fileIds) await enqueueJob('upload_file', { fileId: id }, { dedupKey: `upload:${id}`, claimId: c.id, partnerId: p!.id });
}

/** Réponse du client (texte et pièces jointes) sur un dossier validé. */
export async function addClientReply(c: Claim, body: string, fileIds: string[], documentRequestId: string | null = null) {
  const p = await loadPartner(c.partnerId);
  const canSend = Boolean(body.trim()) && supportsOp(p, 'send_claim_message') && c.transmissionState === 'confirmed';
  const [m] = await db
    .insert(claimMessages)
    .values({ claimId: c.id, author: 'client', kind: 'message', body, clientId: c.clientId, documentRequestId, partnerDelivery: canSend ? 'pending' : p ? 'unsupported' : 'none' })
    .returning();
  if (fileIds.length) await db.update(clientFiles).set({ messageId: m!.id }).where(and(inArray(clientFiles.id, fileIds), eq(clientFiles.claimId, c.id)));
  if (canSend) await enqueueJob('send_message', { messageId: m!.id }, { dedupKey: `message:${m!.id}`, claimId: c.id, partnerId: p!.id });
  await queueFileUploads(c, p, fileIds);
  await db.update(claims).set({ lastActivityAt: new Date() }).where(eq(claims.id, c.id));
  return m!;
}

/** Remise en file manuelle d'une tâche échouée, annulée ou suspendue. */
export async function retryJob(jobId: string) {
  await db
    .update(ecJobs)
    .set({ status: 'queued', runAfter: new Date(), attempts: 0, lastError: null, finishedAt: null, lockedBy: null, lockedUntil: null })
    .where(and(eq(ecJobs.id, jobId), inArray(ecJobs.status, ['failed', 'cancelled', 'paused'])));
}

export async function dueJobsCount() {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(ecJobs).where(and(eq(ecJobs.status, 'queued'), lte(ecJobs.runAfter, new Date())));
  return r?.n ?? 0;
}
