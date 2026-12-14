'use server';

import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  veilleCompanies,
  veilleCompanyCampaigns,
  veilleCompanyHistory,
  veilleContacts,
  veilleEnrichmentStates,
  veilleEstablishments,
  veilleEvents,
  veilleMandates,
  veillePeople,
  veilleCampaigns,
} from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { normalizeContact, onlyDigits } from '../normalize';
import { CONTACT_KIND_VALUES, CONTACT_SCOPES, VERIFICATION_STATUSES, type ContactKind, type EnrichmentPlan } from '../types';
import { ENRICHMENT_SOURCES } from '../connectors/registry';
import { enqueueJob } from '../engine/jobs';
import { createOpportunity, rescore } from '../engine/campaign';
import { loadSource } from '../engine/sources';
import { storeRecord } from '../engine/store';
import { getVeilleSettings, webCtx } from '../server';
import { all, guard, refresh, runAfterResponse, str, uuid } from './common';

const paths = (id: string) => [`/admin/veille/entreprises/${id}`, '/admin/veille/entreprises'];

async function history(companyId: string, field: string, oldValue: unknown, newValue: unknown, userId: string) {
  await db.insert(veilleCompanyHistory).values({ companyId, field, oldValue: oldValue === null || oldValue === undefined ? null : String(oldValue), newValue: newValue === null || newValue === undefined ? null : String(newValue), sourceKey: 'manual', userId });
}

export async function addContactAction(companyId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('veille:companies');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(companyId).success) return { ok: false, message: 'Identifiant invalide.' };
  const kind = str(fd, 'kind') as ContactKind;
  const value = str(fd, 'value');
  const scope = str(fd, 'scope') || 'company';
  if (!(CONTACT_KIND_VALUES as string[]).includes(kind) || !CONTACT_SCOPES.some((s) => s.value === scope)) return { ok: false, message: 'Type ou portée invalide.' };
  const normalized = normalizeContact(kind, value);
  if (!normalized) return { ok: false, message: 'Valeur invalide pour ce type de coordonnée.' };
  const sourceUrl = str(fd, 'sourceUrl');
  await db
    .insert(veilleContacts)
    .values({ companyId, kind, value, normalizedValue: normalized, scope, contactLabel: str(fd, 'label') || null, sourceKey: 'manual', sourceUrl: sourceUrl || null, verificationStatus: 'manual', manual: true, confidence: 100 })
    .onConflictDoUpdate({ target: [veilleContacts.companyId, veilleContacts.kind, veilleContacts.normalizedValue], set: { manual: true, verificationStatus: 'manual', updatedAt: new Date() } });
  await history(companyId, `contact:${kind}`, null, value, g.user.id);
  const [c] = await db.select().from(veilleCompanies).where(eq(veilleCompanies.id, companyId));
  if (c) await rescore(await webCtx(10_000), c);
  refresh(...paths(companyId));
  return { ok: true, message: 'Coordonnée ajoutée.' };
}

export async function setContactStatusAction(contactId: string, status: string): Promise<ActionResult> {
  const g = await guard('veille:companies');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(contactId).success || !VERIFICATION_STATUSES.some((s) => s.value === status)) return { ok: false, message: 'Données invalides.' };
  const [row] = await db.update(veilleContacts).set({ verificationStatus: status, lastVerifiedAt: new Date(), updatedAt: new Date() }).where(eq(veilleContacts.id, contactId)).returning();
  if (!row) return { ok: false, message: 'Coordonnée introuvable.' };
  await history(row.companyId, `contact:${row.kind}:statut`, null, status, g.user.id);
  refresh(...paths(row.companyId));
  return { ok: true };
}

export async function deleteContactAction(contactId: string): Promise<ActionResult> {
  const g = await guard('veille:companies');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(contactId).success) return { ok: false, message: 'Identifiant invalide.' };
  const [row] = await db.delete(veilleContacts).where(eq(veilleContacts.id, contactId)).returning();
  if (row) {
    await history(row.companyId, `contact:${row.kind}`, row.value, null, g.user.id);
    refresh(...paths(row.companyId));
  }
  return { ok: true, message: 'Coordonnée supprimée.' };
}

export async function updateCompanyAction(companyId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('veille:companies');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(companyId).success) return { ok: false, message: 'Identifiant invalide.' };
  const [c] = await db.select().from(veilleCompanies).where(eq(veilleCompanies.id, companyId));
  if (!c) return { ok: false, message: 'Entreprise introuvable.' };
  const notes = str(fd, 'notes').slice(0, 8000);
  const optOut = fd.get('prospectingOptOut') === 'on';
  const optOutReason = str(fd, 'optOutReason') || (optOut ? 'Opposition saisie manuellement' : null);
  const scoreRaw = str(fd, 'score');
  const priorityId = str(fd, 'priorityId');
  const manualScore = scoreRaw !== '';
  if (manualScore && !/^-?\d{1,6}$/.test(scoreRaw)) return { ok: false, message: 'Score invalide.' };
  await db
    .update(veilleCompanies)
    .set({
      notes,
      prospectingOptOut: optOut,
      optOutReason: optOut ? optOutReason : null,
      scoreManual: manualScore,
      ...(manualScore ? { score: Number(scoreRaw), priorityId: uuid.safeParse(priorityId).success ? priorityId : null, qualificationStatus: str(fd, 'qualification') || 'qualified' } : {}),
      updatedAt: new Date(),
    })
    .where(eq(veilleCompanies.id, companyId));
  if (optOut !== c.prospectingOptOut) await history(companyId, 'prospectingOptOut', c.prospectingOptOut, optOut, g.user.id);
  if (manualScore && Number(scoreRaw) !== c.score) await history(companyId, 'score', c.score, scoreRaw, g.user.id);
  if (!manualScore && c.scoreManual) {
    const [fresh] = await db.select().from(veilleCompanies).where(eq(veilleCompanies.id, companyId));
    await rescore(await webCtx(10_000), fresh!);
  }
  refresh(...paths(companyId));
  return { ok: true, message: 'Fiche mise à jour.' };
}

/** Actualise la fiche depuis une source de consultation (Sirene, RNE, Recherche d'entreprises). */
export async function refreshCompanyAction(companyId: string, sourceKey: string): Promise<ActionResult> {
  const g = await guard('veille:run');
  if ('error' in g) return g.error;
  const [c] = uuid.safeParse(companyId).success ? await db.select().from(veilleCompanies).where(eq(veilleCompanies.id, companyId)) : [];
  if (!c) return { ok: false, message: 'Entreprise introuvable.' };
  const ctx = await webCtx(60_000);
  const src = await loadSource(ctx, sourceKey);
  if (!src?.enabled || !src.connector.lookup) return { ok: false, message: 'Source désactivée ou sans consultation par SIREN.' };
  try {
    const rec = await src.connector.lookup(ctx, src, c.siren);
    if (!rec) return { ok: false, message: 'Aucune donnée pour ce SIREN dans cette source.' };
    await storeRecord(ctx, rec, { sourceKey });
    const [fresh] = await db.select().from(veilleCompanies).where(eq(veilleCompanies.id, companyId));
    await rescore(ctx, fresh!);
  } catch (err) {
    return { ok: false, message: `Échec : ${(err as Error).message}` };
  }
  refresh(...paths(companyId));
  return { ok: true, message: 'Fiche actualisée.' };
}

/** Programme une tentative d'enrichissement immédiate (plan de la campagne ou sources choisies). */
export async function enrichNowAction(companyId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('veille:run');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(companyId).success) return { ok: false, message: 'Identifiant invalide.' };
  const sources = all(fd, 'sources').filter((s) => ENRICHMENT_SOURCES.some((e) => e.key === s));
  const targets = all(fd, 'targets').filter((t): t is ContactKind => (CONTACT_KIND_VALUES as string[]).includes(t));
  const [state] = await db.select().from(veilleEnrichmentStates).where(eq(veilleEnrichmentStates.companyId, companyId));
  const plan: EnrichmentPlan | undefined =
    sources.length && targets.length
      ? { enabled: true, delaysHours: state?.plan.delaysHours ?? [0], maxAttempts: Math.max((state?.attempts ?? 0) + 1, state?.plan.maxAttempts ?? 1), sources, targets, stopWhen: 'all_found' }
      : state?.plan
        ? { ...state.plan, maxAttempts: Math.max(state.plan.maxAttempts, state.attempts + 1) }
        : undefined;
  if (!plan) return { ok: false, message: 'Choisissez les sources et les informations recherchées.' };
  const now = new Date();
  await db
    .insert(veilleEnrichmentStates)
    .values({ companyId, plan, status: 'scheduled', nextAttemptAt: now })
    .onConflictDoUpdate({ target: veilleEnrichmentStates.companyId, set: { plan, status: 'scheduled', nextAttemptAt: now, updatedAt: now } });
  const settings = await getVeilleSettings();
  const { job, created } = await enqueueJob(db, { type: 'enrich', companyId, payload: { companyIds: [companyId] }, dedupKey: `enrich:${companyId}`, trigger: 'manual', maxAttempts: settings.technical.jobMaxAttempts, createdById: g.user.id });
  if (created) runAfterResponse(job.id);
  refresh(...paths(companyId), '/admin/veille/enrichissement');
  return { ok: true, message: created ? 'Enrichissement lancé en arrière-plan.' : 'Un enrichissement est déjà en cours.' };
}

export async function setEnrichmentStateAction(companyId: string, status: 'paused' | 'scheduled' | 'cancelled'): Promise<ActionResult> {
  const g = await guard('veille:run');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(companyId).success) return { ok: false, message: 'Identifiant invalide.' };
  await db
    .update(veilleEnrichmentStates)
    .set({ status, ...(status === 'scheduled' ? { nextAttemptAt: new Date() } : {}), updatedAt: new Date() })
    .where(eq(veilleEnrichmentStates.companyId, companyId));
  await db.update(veilleCompanies).set({ enrichmentStatus: status }).where(eq(veilleCompanies.id, companyId));
  refresh(...paths(companyId), '/admin/veille/enrichissement');
  return { ok: true };
}

export async function createOpportunityAction(companyId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('veille:opportunities');
  if ('error' in g) return g.error;
  const [c] = uuid.safeParse(companyId).success ? await db.select().from(veilleCompanies).where(eq(veilleCompanies.id, companyId)) : [];
  if (!c) return { ok: false, message: 'Entreprise introuvable.' };
  if (c.prospectingOptOut) return { ok: false, message: `Entreprise opposée à la prospection : ${c.optOutReason ?? ''}` };
  const eventId = str(fd, 'eventId');
  const campaignId = str(fd, 'campaignId');
  const [event] = uuid.safeParse(eventId).success ? await db.select().from(veilleEvents).where(and(eq(veilleEvents.id, eventId), eq(veilleEvents.companyId, companyId))) : [];
  const [campaign] = uuid.safeParse(campaignId).success ? await db.select().from(veilleCampaigns).where(eq(veilleCampaigns.id, campaignId)) : [];
  const id = await createOpportunity(await webCtx(10_000), { company: c, eventId: event?.id ?? null, campaign: campaign ?? null, score: null, userId: g.user.id });
  refresh(...paths(companyId), '/admin/veille/opportunites');
  return id ? { ok: true, message: 'Opportunité créée.', id } : { ok: false, message: 'Une opportunité existe déjà pour cet événement.' };
}

/**
 * Fusion manuelle : rattache à la fiche conservée les établissements, dirigeants, coordonnées,
 * événements, opportunités et campagnes d'une fiche en double, puis supprime le doublon.
 */
export async function mergeCompaniesAction(targetId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('veille:companies');
  if ('error' in g) return g.error;
  const siren = onlyDigits(str(fd, 'duplicateSiren'));
  if (!uuid.safeParse(targetId).success || siren.length !== 9) return { ok: false, message: 'SIREN du doublon invalide.' };
  const [target] = await db.select().from(veilleCompanies).where(eq(veilleCompanies.id, targetId));
  const [dup] = await db.select().from(veilleCompanies).where(eq(veilleCompanies.siren, siren));
  if (!target || !dup || dup.id === target.id) return { ok: false, message: 'Fiche en double introuvable.' };
  await db.transaction(async (tx) => {
    await tx.update(veilleEstablishments).set({ companyId: target.id }).where(eq(veilleEstablishments.companyId, dup.id));
    // Dirigeants : les doublons de personne sont fusionnés sur la clé normalisée.
    const people = await tx.select().from(veillePeople).where(eq(veillePeople.companyId, dup.id));
    for (const p of people) {
      const [same] = await tx.select().from(veillePeople).where(and(eq(veillePeople.companyId, target.id), eq(veillePeople.dedupKey, p.dedupKey)));
      if (same) {
        await tx.execute(sql`update veille_mandates m set person_id = ${same.id}, company_id = ${target.id} where m.person_id = ${p.id} and not exists (select 1 from veille_mandates x where x.person_id = ${same.id} and x.role_key = m.role_key)`);
        await tx.delete(veillePeople).where(eq(veillePeople.id, p.id));
      } else {
        await tx.update(veillePeople).set({ companyId: target.id }).where(eq(veillePeople.id, p.id));
        await tx.update(veilleMandates).set({ companyId: target.id }).where(eq(veilleMandates.personId, p.id));
      }
    }
    await tx.execute(sql`update veille_contacts c set company_id = ${target.id} where c.company_id = ${dup.id} and not exists (select 1 from veille_contacts x where x.company_id = ${target.id} and x.kind = c.kind and x.normalized_value = c.normalized_value)`);
    await tx.update(veilleEvents).set({ companyId: target.id }).where(eq(veilleEvents.companyId, dup.id));
    await tx.execute(sql`update veille_opportunities o set company_id = ${target.id} where o.company_id = ${dup.id} and (o.event_id is null or not exists (select 1 from veille_opportunities x where x.company_id = ${target.id} and x.event_id = o.event_id))`);
    const camps = await tx.select().from(veilleCompanyCampaigns).where(eq(veilleCompanyCampaigns.companyId, dup.id));
    if (camps.length) await tx.insert(veilleCompanyCampaigns).values(camps.map((c) => ({ ...c, companyId: target.id }))).onConflictDoNothing();
    await tx.insert(veilleCompanyHistory).values({ companyId: target.id, field: 'fusion', oldValue: dup.siren, newValue: target.siren, sourceKey: 'manual', userId: g.user.id });
    await tx.delete(veilleCompanies).where(eq(veilleCompanies.id, dup.id));
  });
  refresh(...paths(targetId));
  return { ok: true, message: `Fiche ${dup.siren} fusionnée dans ${target.siren}.` };
}
