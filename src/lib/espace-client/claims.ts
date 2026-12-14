import 'server-only';
/**
 * Service des sinistres : accès limité au client propriétaire, brouillon et sauvegarde
 * progressive, validation (déclaration figée), statuts.
 * Toute évolution de statut est historisée ; rien n'est modifié silencieusement après validation.
 */
import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  claimAnswers,
  claimClientStatuses,
  claimDocumentRequests,
  claimMessages,
  claims,
  claimStatusHistory,
  clientCompanyLinks,
  clientFiles,
  contracts,
  insuredCompanies,
  partnerProducts,
  partners,
  partnerStatusMappings,
  questionnaires,
  questionnaireVersions,
  type Claim,
} from '@/lib/db/schema';
import { makeClaimReference } from './config';
import { computeState, formatAnswer, validateAnswer, type EngineState } from './questionnaire/engine';
import type { EngineContext, QuestionDef, QuestionnaireDefinition, StoredAnswer } from './questionnaire/types';
import { getConnector, partnerRuntime } from './connectors/registry';
import { notifyClient } from './notify';
import { deleteFilePermanently } from './storage';

export class ClaimError extends Error {}

/* ───────────── Périmètre du client ───────────── */

export async function clientCompanyIds(clientId: string): Promise<string[]> {
  const rows = await db.select({ id: clientCompanyLinks.companyId }).from(clientCompanyLinks).where(eq(clientCompanyLinks.clientId, clientId));
  return rows.map((r) => r.id);
}

/** Contrats visibles par le client : ceux de ses entreprises ou ceux qui lui sont rattachés. */
export async function clientContracts(clientId: string) {
  const companyIds = await clientCompanyIds(clientId);
  const scope = companyIds.length ? or(eq(contracts.clientId, clientId), inArray(contracts.companyId, companyIds)) : eq(contracts.clientId, clientId);
  return db
    .select({ contract: contracts, partnerName: partners.name, productName: partnerProducts.name, companyName: insuredCompanies.name })
    .from(contracts)
    .leftJoin(partners, eq(partners.id, contracts.partnerId))
    .leftJoin(partnerProducts, eq(partnerProducts.id, contracts.productId))
    .innerJoin(insuredCompanies, eq(insuredCompanies.id, contracts.companyId))
    .where(scope)
    .orderBy(desc(contracts.effectiveDate));
}

export async function assertContractAccess(clientId: string, contractId: string) {
  const found = (await clientContracts(clientId)).find((c) => c.contract.id === contractId);
  if (!found) throw new ClaimError('Contrat introuvable.');
  return found;
}

export async function getOwnedClaim(clientId: string, claimId: string): Promise<Claim> {
  const [c] = await db.select().from(claims).where(and(eq(claims.id, claimId), eq(claims.clientId, clientId)));
  if (!c) throw new ClaimError('Déclaration introuvable.');
  return c;
}

export const contractLabel = (c: { number: string | null; productLabel: string | null; insurerName: string | null }, productName?: string | null) =>
  [c.number ? `Contrat ${c.number}` : 'Contrat', productName || c.productLabel, c.insurerName].filter(Boolean).join(' · ');

/* ───────────── Questionnaires applicables ───────────── */

type Target = { partnerId?: string | null; productId?: string | null; contractType?: string | null; claimType?: string | null };

/** Sans ciblage, un questionnaire s'applique à tous les contrats ; sinon à au moins une cible. */
export function targetMatches(targets: Target[], contract: { partnerId: string | null; productId: string | null; contractType: string | null } | null): boolean {
  if (!targets.length) return true;
  return targets.some(
    (t) =>
      (!t.partnerId || t.partnerId === contract?.partnerId) &&
      (!t.productId || t.productId === contract?.productId) &&
      (!t.contractType || (contract?.contractType ?? '').toLowerCase() === t.contractType.toLowerCase()),
  );
}

export async function questionnairesFor(contract: { partnerId: string | null; productId: string | null; contractType: string | null } | null) {
  const rows = await db.select().from(questionnaires).where(and(eq(questionnaires.active, true), sql`${questionnaires.currentVersionId} is not null`)).orderBy(asc(questionnaires.name));
  return rows
    .filter((q) => targetMatches(q.targets, contract))
    .map((q) => ({ id: q.id, name: q.name, description: q.description, claimTypes: [...new Set(q.targets.map((t) => t.claimType).filter((x): x is string => Boolean(x)))] }));
}

/* ───────────── Brouillon ───────────── */

async function uniqueReference(): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const ref = makeClaimReference();
    const [exists] = await db.select({ id: claims.id }).from(claims).where(eq(claims.reference, ref));
    if (!exists) return ref;
  }
  throw new ClaimError('Référence indisponible, réessayez.');
}

export async function startClaim(clientId: string, contractId: string | null, questionnaireId: string): Promise<string> {
  const contractRow = contractId ? (await assertContractAccess(clientId, contractId)).contract : null;
  const [q] = await db.select().from(questionnaires).where(and(eq(questionnaires.id, questionnaireId), eq(questionnaires.active, true)));
  if (!q?.currentVersionId) throw new ClaimError('Ce questionnaire n’est pas disponible.');
  if (!targetMatches(q.targets, contractRow)) throw new ClaimError('Ce questionnaire ne s’applique pas à ce contrat.');
  const [version] = await db.select().from(questionnaireVersions).where(eq(questionnaireVersions.id, q.currentVersionId));
  if (!version) throw new ClaimError('Version du questionnaire introuvable.');
  const [claim] = await db
    .insert(claims)
    .values({
      reference: await uniqueReference(),
      clientId,
      companyId: contractRow?.companyId ?? null,
      contractId: contractRow?.id ?? null,
      partnerId: contractRow?.partnerId ?? null,
      questionnaireId: q.id,
      versionId: version.id,
      // Copie de la définition : une modification ultérieure du questionnaire n'altère pas ce dossier.
      definition: version.definition,
    })
    .returning({ id: claims.id });
  await recordStatus(claim!.id, 'declaration', null, 'draft', 'Brouillon créé', 'client');
  const def = version.definition as unknown as QuestionnaireDefinition;
  const c = await getOwnedClaim(clientId, claim!.id);
  await persistProgress(c, computeState({ questions: def.questions ?? [] }, {}, await engineContextFor(c)));
  return claim!.id;
}

export function claimDefinition(c: Claim): QuestionnaireDefinition {
  const d = (c.definition ?? { questions: [] }) as unknown as QuestionnaireDefinition;
  return { questions: d.questions ?? [], introMessage: d.introMessage, endMessage: d.endMessage };
}

export async function loadAnswers(claimId: string): Promise<Record<string, StoredAnswer>> {
  const rows = await db.select().from(claimAnswers).where(eq(claimAnswers.claimId, claimId));
  return Object.fromEntries(rows.map((r) => [r.questionKey, { value: r.value, skipped: r.skipped }]));
}

export async function engineContextFor(c: Claim): Promise<EngineContext> {
  const list = await clientContracts(c.clientId);
  const current = list.find((x) => x.contract.id === c.contractId)?.contract ?? null;
  return {
    partnerId: c.partnerId,
    productId: current?.productId ?? null,
    contract: current
      ? {
          number: current.number,
          status: current.status,
          insurerName: current.insurerName,
          productLabel: current.productLabel,
          contractType: current.contractType,
          productId: current.productId,
          partnerId: current.partnerId,
          effectiveDate: current.effectiveDate,
          expiryDate: current.expiryDate,
          activities: current.activities,
        }
      : null,
    contracts: list.map((x) => ({ id: x.contract.id, label: contractLabel(x.contract, x.productName) })),
  };
}

async function persistProgress(c: Claim, state: EngineState) {
  await db
    .update(claims)
    .set({ currentQuestionKey: state.current, progress: { path: state.path, answered: state.answered, missing: state.missing }, lastActivityAt: new Date() })
    .where(eq(claims.id, c.id));
}

async function applyTargetField(c: Claim, q: QuestionDef, v: unknown) {
  switch (q.targetField) {
    case 'claim.occurredOn':
      if (typeof v === 'string') await db.update(claims).set({ occurredOn: v }).where(eq(claims.id, c.id));
      break;
    case 'claim.summary':
      if (typeof v === 'string') await db.update(claims).set({ summary: v.slice(0, 5000) }).where(eq(claims.id, c.id));
      break;
    case 'claim.location':
      await db.update(claims).set({ location: typeof v === 'string' ? v : formatAnswer(q, { value: v }) }).where(eq(claims.id, c.id));
      break;
    case 'claim.estimatedAmount':
      if (typeof v === 'number') await db.update(claims).set({ estimatedAmount: v.toFixed(2) }).where(eq(claims.id, c.id));
      break;
  }
}

/** Enregistre une réponse (ou la question passée) et renvoie l'état du parcours. */
export async function saveAnswer(clientId: string, claimId: string, key: string, raw: unknown, skip = false): Promise<{ ok: true; state: EngineState } | { ok: false; error: string }> {
  let c = await getOwnedClaim(clientId, claimId);
  if (c.declarationState !== 'draft') return { ok: false, error: 'Cette déclaration est déjà validée : elle ne peut plus être modifiée.' };
  const def = claimDefinition(c);
  const q = def.questions.find((x) => x.key === key);
  if (!q) return { ok: false, error: 'Question introuvable.' };
  const answers = await loadAnswers(c.id);
  let ctx = await engineContextFor(c);
  const before = computeState(def, answers, ctx);
  if (!before.path.includes(key)) return { ok: false, error: 'Cette question ne fait pas partie de votre parcours.' };

  if (skip) {
    if (before.required[key]) return { ok: false, error: 'Cette question est obligatoire.' };
    await db
      .insert(claimAnswers)
      .values({ claimId: c.id, questionKey: key, value: null, skipped: true })
      .onConflictDoUpdate({ target: [claimAnswers.claimId, claimAnswers.questionKey], set: { value: null, skipped: true, updatedAt: new Date() } });
    answers[key] = { value: null, skipped: true };
  } else {
    if (q.type === 'file_upload' || q.type === 'image_upload') {
      const ids = Array.isArray(raw) ? [...new Set(raw.map(String))] : [];
      const files = ids.length
        ? await db.select({ id: clientFiles.id }).from(clientFiles).where(and(inArray(clientFiles.id, ids), eq(clientFiles.claimId, c.id), eq(clientFiles.questionKey, key), isNull(clientFiles.deletedAt)))
        : [];
      if (files.length !== ids.length) return { ok: false, error: 'Fichier introuvable.' };
      raw = ids;
    }
    const res = validateAnswer(q, raw, ctx);
    if (!res.ok) return { ok: false, error: res.error };
    await db
      .insert(claimAnswers)
      .values({ claimId: c.id, questionKey: key, value: res.value, skipped: false })
      .onConflictDoUpdate({ target: [claimAnswers.claimId, claimAnswers.questionKey], set: { value: res.value, skipped: false, updatedAt: new Date() } });
    answers[key] = { value: res.value };
    if (q.type === 'contract_select') {
      const chosen = (await clientContracts(clientId)).find((x) => x.contract.id === res.value)!.contract;
      await db.update(claims).set({ contractId: chosen.id, partnerId: chosen.partnerId, companyId: chosen.companyId }).where(eq(claims.id, c.id));
      c = await getOwnedClaim(clientId, claimId);
      ctx = await engineContextFor(c);
    }
    await applyTargetField(c, q, res.value);
  }
  const state = computeState(def, answers, ctx);
  await persistProgress(c, state);
  return { ok: true, state };
}

/** Retire une pièce d'un brouillon (suppression définitive) et met à jour la réponse associée. */
export async function removeDraftFile(clientId: string, claimId: string, fileId: string) {
  const c = await getOwnedClaim(clientId, claimId);
  if (c.declarationState !== 'draft') throw new ClaimError('La déclaration est validée : les pièces ne peuvent plus être retirées.');
  const [f] = await db.select().from(clientFiles).where(and(eq(clientFiles.id, fileId), eq(clientFiles.claimId, c.id)));
  if (!f) throw new ClaimError('Fichier introuvable.');
  if (f.questionKey) {
    const [a] = await db.select().from(claimAnswers).where(and(eq(claimAnswers.claimId, c.id), eq(claimAnswers.questionKey, f.questionKey)));
    if (a && Array.isArray(a.value)) {
      const rest = (a.value as string[]).filter((x) => x !== fileId);
      if (rest.length) await db.update(claimAnswers).set({ value: rest, updatedAt: new Date() }).where(eq(claimAnswers.id, a.id));
      else await db.delete(claimAnswers).where(eq(claimAnswers.id, a.id));
    }
  }
  await deleteFilePermanently(f);
}

/* ───────────── Récapitulatif et validation ───────────── */

export async function buildSummary(c: Claim) {
  const def = claimDefinition(c);
  const answers = await loadAnswers(c.id);
  const ctx = await engineContextFor(c);
  const state = computeState(def, answers, ctx);
  const files = await db.select().from(clientFiles).where(and(eq(clientFiles.claimId, c.id), isNull(clientFiles.deletedAt))).orderBy(asc(clientFiles.createdAt));
  const fileNames = Object.fromEntries(files.map((f) => [f.id, f.filename]));
  const items = state.path.map((key) => {
    const q = def.questions.find((x) => x.key === key)!;
    const a = answers[key];
    const isUpload = q.type === 'file_upload' || q.type === 'image_upload';
    return {
      key,
      label: q.label,
      type: q.type,
      required: state.required[key] ?? false,
      display: formatAnswer(q, a, ctx, fileNames),
      answered: Boolean(a),
      skipped: Boolean(a?.skipped),
      value: a && !a.skipped ? a.value : null,
      fileIds: isUpload && a && Array.isArray(a.value) ? (a.value as string[]) : [],
    };
  });
  return { def, answers, ctx, state, items, files };
}

export async function validateClaim(clientId: string, claimId: string): Promise<{ ok: true } | { ok: false; error: string; missing?: string[] }> {
  const c = await getOwnedClaim(clientId, claimId);
  if (c.declarationState !== 'draft') return { ok: false, error: 'Cette déclaration est déjà validée.' };
  const { def, state, items, files, ctx } = await buildSummary(c);
  if (state.current !== null || state.missing.length) {
    return { ok: false, error: 'Certaines réponses obligatoires manquent.', missing: state.missing.map((k) => def.questions.find((q) => q.key === k)?.label ?? k) };
  }
  const now = new Date();
  const pathFiles = new Set(items.flatMap((i) => i.fileIds));
  const contract = ctx.contracts?.find((x) => x.id === c.contractId) ?? null;
  // Déclaration figée : réponses du parcours (valeur et affichage), pièces (empreinte SHA-256).
  const snapshot = {
    validatedAt: now.toISOString(),
    contract,
    versionId: c.versionId,
    answers: items.map((i) => ({ key: i.key, label: i.label, type: i.type, display: i.display, skipped: i.skipped, value: i.value })),
    files: files.filter((f) => pathFiles.has(f.id)).map((f) => ({ id: f.id, filename: f.filename, contentType: f.contentType, size: f.size, sha256: f.sha256, questionKey: f.questionKey })),
    documentRequests: state.documentRequests,
  };
  const orphan = files.filter((f) => !pathFiles.has(f.id) && f.questionKey);
  const partner = c.partnerId ? (await db.select().from(partners).where(eq(partners.id, c.partnerId)))[0] : null;
  const canTransmit = Boolean(partner?.active && getConnector(partner.connector).supports(partnerRuntime(partner), 'submit_claim'));

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(claims)
      .set({ declarationState: 'validated', validatedAt: now, validatedSnapshot: snapshot, idempotencyKey: randomUUID(), transmissionState: canTransmit ? 'pending' : 'manual', currentQuestionKey: null, lastActivityAt: now })
      .where(and(eq(claims.id, c.id), eq(claims.declarationState, 'draft')))
      .returning();
    if (!row) return null;
    await tx.insert(claimStatusHistory).values([
      { claimId: c.id, kind: 'declaration', fromValue: 'draft', toValue: 'validated', label: 'Déclaration validée par le client', source: 'client' },
      { claimId: c.id, kind: 'transmission', fromValue: 'none', toValue: canTransmit ? 'pending' : 'manual', label: canTransmit ? 'Transmission programmée' : 'Traitement par le cabinet (aucune transmission automatique disponible)', source: 'system' },
    ]);
    for (const d of state.documentRequests) await tx.insert(claimDocumentRequests).values({ claimId: c.id, title: d.label, origin: 'questionnaire' });
    await tx.insert(claimMessages).values({
      claimId: c.id,
      author: 'system',
      kind: 'confirmation',
      body: `Déclaration ${c.reference} enregistrée le ${now.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}. ${canTransmit ? 'Sa transmission au partenaire est en cours : la réception vous sera confirmée ici dès que le partenaire l’aura confirmée.' : 'Elle sera traitée par le cabinet.'}`,
    });
    if (orphan.length) await tx.update(clientFiles).set({ deletedAt: now }).where(inArray(clientFiles.id, orphan.map((f) => f.id)));
    return row;
  });
  if (!updated) return { ok: false, error: 'Cette déclaration est déjà validée.' };
  await notifyClient(clientId, 'claim_registered', { reference: c.reference }, { claimId: c.id, link: `/espace-client/sinistres/${c.id}` });
  if (state.documentRequests.length) await notifyClient(clientId, 'document_requested', { reference: c.reference }, { claimId: c.id, link: `/espace-client/sinistres/${c.id}` });
  return { ok: true };
}

export async function abandonDraft(clientId: string, claimId: string) {
  const c = await getOwnedClaim(clientId, claimId);
  if (c.declarationState !== 'draft') throw new ClaimError('Seul un brouillon peut être abandonné.');
  await db.update(claims).set({ declarationState: 'abandoned', lastActivityAt: new Date() }).where(eq(claims.id, c.id));
  await recordStatus(c.id, 'declaration', 'draft', 'abandoned', 'Brouillon abandonné par le client', 'client');
}

/* ───────────── Statuts ───────────── */

export async function recordStatus(claimId: string, kind: 'declaration' | 'transmission' | 'partner' | 'client', from: string | null, to: string | null, label: string, source: string, userId?: string | null, note?: string | null) {
  await db.insert(claimStatusHistory).values({ claimId, kind, fromValue: from, toValue: to, label, source, userId: userId ?? null, note: note ?? null });
}

/** Statut communiqué par le partenaire : conservé tel quel, puis traduit si une correspondance existe. */
export async function applyPartnerStatus(c: Claim, code: string | null, label: string | null, closedFlag?: boolean) {
  const changed = Boolean(code || label) && ((code ?? null) !== c.partnerStatusCode || (label ?? null) !== c.partnerStatusLabel);
  let closed = Boolean(closedFlag);
  if (changed) {
    const now = new Date();
    await db.update(claims).set({ partnerStatusCode: code, partnerStatusLabel: label, partnerStatusAt: now, lastActivityAt: now }).where(eq(claims.id, c.id));
    await recordStatus(c.id, 'partner', c.partnerStatusCode ?? c.partnerStatusLabel, code ?? label, label ?? code ?? '', 'partner');
    if (code && c.partnerId) {
      const [m] = await db.select().from(partnerStatusMappings).where(and(eq(partnerStatusMappings.partnerId, c.partnerId), eq(partnerStatusMappings.externalCode, code)));
      if (m?.clientStatusId && m.clientStatusId !== c.clientStatusId) {
        const [st] = await db.select().from(claimClientStatuses).where(eq(claimClientStatuses.id, m.clientStatusId));
        await db.update(claims).set({ clientStatusId: m.clientStatusId }).where(eq(claims.id, c.id));
        await recordStatus(c.id, 'client', c.clientStatusId, m.clientStatusId, st?.label ?? '', 'partner');
        if (st?.isClosed) closed = true;
      }
      if (m?.isClosed) closed = true;
    }
    await db.insert(claimMessages).values({ claimId: c.id, author: 'system', kind: 'status', body: `Statut communiqué par le partenaire : ${label ?? code}.` });
    await notifyClient(c.clientId, 'status_changed', { reference: c.reference }, { claimId: c.id, link: `/espace-client/sinistres/${c.id}` });
  }
  if (closed && !c.closedAt) await closeClaim(c, 'partner');
}

export async function closeClaim(c: Claim, source: 'partner' | 'staff', userId?: string | null) {
  const [row] = await db.update(claims).set({ closedAt: new Date(), lastActivityAt: new Date() }).where(and(eq(claims.id, c.id), isNull(claims.closedAt))).returning({ id: claims.id });
  if (!row) return;
  await recordStatus(c.id, 'client', null, 'closed', 'Dossier clôturé', source, userId);
  await notifyClient(c.clientId, 'claim_closed', { reference: c.reference }, { claimId: c.id, link: `/espace-client/sinistres/${c.id}` });
}

export async function claimMessagesFor(claimId: string, includeInternal: boolean) {
  return db
    .select()
    .from(claimMessages)
    .where(includeInternal ? eq(claimMessages.claimId, claimId) : and(eq(claimMessages.claimId, claimId), eq(claimMessages.visibility, 'client')))
    .orderBy(asc(claimMessages.createdAt));
}
