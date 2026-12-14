'use server';
/**
 * Back-office : interventions sur les sinistres. Chaque intervention est historisée avec son
 * auteur ; les notes internes ne sont jamais visibles du client ; les statuts communiqués par
 * le partenaire ne sont jamais réécrits.
 */
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { claimClientStatuses, claimDocumentRequests, claimMessages, claims, partnerTransmissions } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { applyPartnerStatus, closeClaim, recordStatus } from '../claims';
import { notifyClient } from '../notify';
import { enqueueJob, loadPartner, supportsOp } from '../processing';
import { ecLog } from '../server';
import { bool, done, fail, guard, isUuid, opt, processAfterResponse, refresh, str } from './admin-common';

async function loadClaim(id: string) {
  if (!isUuid(id)) return null;
  const [c] = await db.select().from(claims).where(eq(claims.id, id));
  return c ?? null;
}

const link = (id: string) => `/espace-client/sinistres/${id}`;
const page = (id: string) => `/admin/espace-client/sinistres/${id}`;

export async function postStaffMessage(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:claims');
  if ('error' in g) return g.error;
  const c = await loadClaim(str(fd, 'claimId'));
  if (!c) return fail('Sinistre inconnu.');
  const body = str(fd, 'body').slice(0, 20000);
  if (!body) return fail('Message vide.');
  const internal = str(fd, 'visibility') === 'internal';
  await db.insert(claimMessages).values({ claimId: c.id, author: 'staff', visibility: internal ? 'internal' : 'client', kind: internal ? 'note' : 'message', body, userId: g.user.id });
  await db.update(claims).set({ lastActivityAt: new Date() }).where(eq(claims.id, c.id));
  if (!internal) await notifyClient(c.clientId, 'new_message', { reference: c.reference }, { claimId: c.id, link: link(c.id) });
  refresh(page(c.id));
  return done(internal ? 'Note interne enregistrée (non visible du client).' : 'Message envoyé au client.');
}

export async function requestDocument(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:claims');
  if ('error' in g) return g.error;
  const c = await loadClaim(str(fd, 'claimId'));
  if (!c) return fail('Sinistre inconnu.');
  if (c.declarationState !== 'validated') return fail('La déclaration n’est pas encore validée.');
  const title = str(fd, 'title').slice(0, 300);
  if (!title) return fail('Intitulé du document requis.');
  const [r] = await db.insert(claimDocumentRequests).values({ claimId: c.id, title, description: opt(fd, 'description'), origin: 'staff', createdById: g.user.id }).returning({ id: claimDocumentRequests.id });
  await db.insert(claimMessages).values({ claimId: c.id, author: 'staff', kind: 'document_request', body: `Document demandé : ${title}`, userId: g.user.id, documentRequestId: r!.id });
  await notifyClient(c.clientId, 'document_requested', { reference: c.reference }, { claimId: c.id, link: link(c.id) });
  refresh(page(c.id));
  return done('Demande envoyée au client.');
}

export async function cancelDocumentRequest(id: string): Promise<ActionResult> {
  const g = await guard('ec:claims');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Demande inconnue.');
  const [r] = await db.update(claimDocumentRequests).set({ status: 'cancelled' }).where(and(eq(claimDocumentRequests.id, id), eq(claimDocumentRequests.status, 'open'))).returning();
  if (!r) return fail('Cette demande n’est plus ouverte.');
  refresh(page(r.claimId));
  return done('Demande annulée.');
}

/** Statut présenté au client, choisi par le cabinet (distinct du statut communiqué par le partenaire). */
export async function setClaimClientStatus(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:claims');
  if ('error' in g) return g.error;
  const c = await loadClaim(str(fd, 'claimId'));
  if (!c) return fail('Sinistre inconnu.');
  const statusId = opt(fd, 'clientStatusId');
  if (statusId && !isUuid(statusId)) return fail('Statut inconnu.');
  const [st] = statusId ? await db.select().from(claimClientStatuses).where(eq(claimClientStatuses.id, statusId)) : [];
  if (statusId && !st) return fail('Statut inconnu.');
  if ((statusId ?? null) === c.clientStatusId) return done('Statut inchangé.');
  await db.update(claims).set({ clientStatusId: statusId, lastActivityAt: new Date() }).where(eq(claims.id, c.id));
  await recordStatus(c.id, 'client', c.clientStatusId, statusId, st?.label ?? 'Statut retiré', 'staff', g.user.id, opt(fd, 'note'));
  if (st) await notifyClient(c.clientId, 'status_changed', { reference: c.reference }, { claimId: c.id, link: link(c.id) });
  if (st?.isClosed && !c.closedAt) await closeClaim(c, 'staff', g.user.id);
  refresh(page(c.id));
  return done('Statut mis à jour.');
}

export async function closeClaimAction(id: string): Promise<ActionResult> {
  const g = await guard('ec:claims');
  if ('error' in g) return g.error;
  const c = await loadClaim(id);
  if (!c) return fail('Sinistre inconnu.');
  if (c.closedAt) return fail('Dossier déjà clôturé.');
  await closeClaim(c, 'staff', g.user.id);
  refresh(page(c.id));
  return done('Dossier clôturé.');
}

export async function reopenClaim(id: string): Promise<ActionResult> {
  const g = await guard('ec:claims');
  if ('error' in g) return g.error;
  const c = await loadClaim(id);
  if (!c?.closedAt) return fail('Ce dossier n’est pas clôturé.');
  await db.update(claims).set({ closedAt: null, lastActivityAt: new Date() }).where(eq(claims.id, c.id));
  await recordStatus(c.id, 'client', 'closed', null, 'Dossier rouvert', 'staff', g.user.id);
  refresh(page(c.id));
  return done('Dossier rouvert.');
}

/**
 * Transmission (ou nouvelle tentative). Une transmission « à vérifier » n'est relancée que si
 * le cabinet confirme avoir vérifié auprès du partenaire qu'elle n'a pas été reçue.
 */
export async function transmitClaimNow(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:transmit');
  if ('error' in g) return g.error;
  const c = await loadClaim(str(fd, 'claimId'));
  if (!c) return fail('Sinistre inconnu.');
  if (c.declarationState !== 'validated') return fail('Seule une déclaration validée peut être transmise.');
  if (c.transmissionState === 'confirmed') return fail('La réception est déjà confirmée par le partenaire.');
  if (c.transmissionState === 'sending') return fail('Une transmission est en cours.');
  const p = await loadPartner(c.partnerId);
  if (!supportsOp(p, 'submit_claim')) return fail('Aucune transmission automatique n’est configurée pour ce partenaire : traitez le dossier manuellement.');
  const force = c.transmissionState === 'uncertain';
  if (force && !bool(fd, 'verified')) return fail('Confirmez d’abord avoir vérifié auprès du partenaire que la déclaration n’a pas été reçue.');
  if (c.transmissionState !== 'pending') {
    await db.update(claims).set({ transmissionState: 'pending', transmissionError: null }).where(eq(claims.id, c.id));
    await recordStatus(c.id, 'transmission', c.transmissionState, 'pending', force ? 'Nouvelle tentative après vérification auprès du partenaire' : 'Nouvelle tentative demandée par le cabinet', 'staff', g.user.id, opt(fd, 'note'));
  }
  const jobId = await enqueueJob('transmit_claim', { claimId: c.id, force }, { dedupKey: `transmit:${c.id}`, claimId: c.id, partnerId: c.partnerId, createdById: g.user.id });
  if (!jobId) return fail('Une transmission est déjà programmée.');
  await ecLog('info', 'transmission', `Transmission de ${c.reference} demandée par ${g.user.email}`, { claimId: c.id, partnerId: c.partnerId, jobId });
  processAfterResponse(jobId);
  refresh(page(c.id));
  return done('Transmission programmée.');
}

/**
 * Réception confirmée par le partenaire hors API (courriel, extranet, téléphone) : saisie par
 * le cabinet avec justification obligatoire. Aucune confirmation n'est déduite automatiquement.
 */
export async function recordManualConfirmation(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:transmit');
  if ('error' in g) return g.error;
  const c = await loadClaim(str(fd, 'claimId'));
  if (!c) return fail('Sinistre inconnu.');
  if (c.declarationState !== 'validated') return fail('La déclaration n’est pas validée.');
  if (c.transmissionState === 'confirmed') return fail('La réception est déjà confirmée.');
  if (c.transmissionState === 'sending') return fail('Une transmission est en cours : attendez son résultat.');
  const note = str(fd, 'note').slice(0, 2000);
  if (note.length < 5) return fail('Indiquez comment le partenaire a confirmé la réception.');
  const externalId = opt(fd, 'externalId');
  await db.update(claims).set({ transmissionState: 'confirmed', transmissionError: null, externalClaimId: externalId ?? c.externalClaimId, lastActivityAt: new Date() }).where(eq(claims.id, c.id));
  if (c.partnerId) {
    await db
      .insert(partnerTransmissions)
      .values({ partnerId: c.partnerId, claimId: c.id, operation: 'submit_claim', dedupKey: `submit_claim:${c.id}`, status: 'confirmed', externalId, triggeredById: g.user.id, request: { manual: true, note }, finishedAt: new Date() })
      .onConflictDoUpdate({ target: partnerTransmissions.dedupKey, set: { status: 'confirmed', externalId, triggeredById: g.user.id, request: { manual: true, note }, finishedAt: new Date() } });
  }
  await recordStatus(c.id, 'transmission', c.transmissionState, 'confirmed', 'Réception confirmée par le partenaire (saisie par le cabinet)', 'staff', g.user.id, note);
  await db.insert(claimMessages).values({ claimId: c.id, author: 'system', kind: 'confirmation', body: `La réception de la déclaration a été confirmée par le partenaire${externalId ? ` (numéro de dossier : ${externalId})` : ''}.` });
  await notifyClient(c.clientId, 'transmission_confirmed', { reference: c.reference }, { claimId: c.id, link: link(c.id) });
  refresh(page(c.id));
  return done('Confirmation de réception enregistrée.');
}

export async function setManualHandling(id: string): Promise<ActionResult> {
  const g = await guard('ec:transmit');
  if ('error' in g) return g.error;
  const c = await loadClaim(id);
  if (!c || c.declarationState !== 'validated') return fail('Sinistre inconnu.');
  if (c.transmissionState === 'confirmed' || c.transmissionState === 'manual' || c.transmissionState === 'sending') return fail('Changement impossible depuis cet état.');
  await db.update(claims).set({ transmissionState: 'manual', transmissionError: null }).where(eq(claims.id, c.id));
  await recordStatus(c.id, 'transmission', c.transmissionState, 'manual', 'Traitement manuel décidé par le cabinet', 'staff', g.user.id);
  refresh(page(c.id));
  return done('Dossier passé en traitement manuel.');
}

/** Statut communiqué par le partenaire hors API, reproduit sans modification. */
export async function recordPartnerStatus(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:claims');
  if ('error' in g) return g.error;
  const c = await loadClaim(str(fd, 'claimId'));
  if (!c) return fail('Sinistre inconnu.');
  const code = opt(fd, 'code');
  const label = opt(fd, 'label');
  if (!code && !label) return fail('Indiquez le statut communiqué par le partenaire.');
  await applyPartnerStatus(c, code, label);
  await ecLog('info', 'statut', `Statut partenaire saisi par ${g.user.email} pour ${c.reference}`, { claimId: c.id, data: { code, label } });
  refresh(page(c.id));
  return done('Statut du partenaire enregistré.');
}

export async function syncClaimNow(id: string): Promise<ActionResult> {
  const g = await guard('ec:claims');
  if ('error' in g) return g.error;
  const c = await loadClaim(id);
  if (!c) return fail('Sinistre inconnu.');
  if (!c.externalClaimId) return fail('Le numéro de dossier chez le partenaire n’est pas connu.');
  const jobId = await enqueueJob('sync_claim', { claimId: c.id }, { dedupKey: `sync_claim:${c.id}`, claimId: c.id, partnerId: c.partnerId, createdById: g.user.id });
  if (!jobId) return fail('Une synchronisation est déjà programmée.');
  processAfterResponse(jobId);
  return done('Synchronisation lancée.');
}
