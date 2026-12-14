/**
 * Campagnes : résolution des codes NAF (directs, groupes, correspondances facultatives),
 * rapprochement d'une fiche avec les critères, scoring et création d'opportunités.
 */
import { and, count, eq, inArray, or } from 'drizzle-orm';
import {
  nafCodes,
  nafCorrespondences,
  nafNomenclatures,
  veilleCampaignGroups,
  veilleCampaignNaf,
  veilleCampaigns,
  veilleCompanies,
  veilleCompanyCampaigns,
  veilleContacts,
  veilleEstablishments,
  veilleEventCampaigns,
  veilleEvents,
  veilleGroupNaf,
  veilleGroups,
  veilleOpportunities,
  veilleScoringCriteria,
  veilleScoringThresholds,
  type VeilleCampaign,
  type VeilleCompany,
} from '@/lib/db/schema';
import { makeReference } from '@/lib/leads/reference';
import { monthsBetween } from '../normalize';
import { computeScore, matchesCommercialCriteria, type ScoreResult } from '../rules';
import type { CampaignCriteria, CompanyFacts } from '../types';
import { departmentsOfRegions } from '../connectors/geo';
import type { Ctx } from './context';

export const nafKey = (code: string | null | undefined) => (code ?? '').replace(/[.\s]/g, '').toUpperCase();

export interface ResolvedCampaign {
  campaign: VeilleCampaign;
  /** Clé de nomenclature → codes (format publié). */
  nafByNomenclature: Record<string, string[]>;
  /** Codes normalisés (sans point) pour le rapprochement. */
  nafSet: Set<string>;
  departments: string[];
}

export async function resolveCampaign(ctx: Ctx, campaign: VeilleCampaign): Promise<ResolvedCampaign> {
  const { db } = ctx;
  const direct = await db.select({ id: veilleCampaignNaf.nafCodeId }).from(veilleCampaignNaf).where(eq(veilleCampaignNaf.campaignId, campaign.id));
  const viaGroups = await db
    .select({ id: veilleGroupNaf.nafCodeId })
    .from(veilleCampaignGroups)
    .innerJoin(veilleGroups, and(eq(veilleGroups.id, veilleCampaignGroups.groupId), eq(veilleGroups.active, true)))
    .innerJoin(veilleGroupNaf, eq(veilleGroupNaf.groupId, veilleGroups.id))
    .where(eq(veilleCampaignGroups.campaignId, campaign.id));
  let ids = [...new Set([...direct, ...viaGroups].map((r) => r.id))];
  if (campaign.criteria.includeCorrespondences && ids.length) {
    const corr = await db
      .select({ a: nafCorrespondences.fromCodeId, b: nafCorrespondences.toCodeId })
      .from(nafCorrespondences)
      .where(or(inArray(nafCorrespondences.fromCodeId, ids), inArray(nafCorrespondences.toCodeId, ids)));
    ids = [...new Set([...ids, ...corr.flatMap((c) => [c.a, c.b])])];
  }
  const rows = ids.length
    ? await db
        .select({ code: nafCodes.code, nomenclature: nafNomenclatures.key })
        .from(nafCodes)
        .innerJoin(nafNomenclatures, eq(nafNomenclatures.id, nafCodes.nomenclatureId))
        .where(inArray(nafCodes.id, ids))
    : [];
  const nafByNomenclature: Record<string, string[]> = {};
  for (const r of rows) (nafByNomenclature[r.nomenclature] ??= []).push(r.code);
  const c = campaign.criteria;
  const fromRegions = c.regions?.length ? await departmentsOfRegions(ctx, c.regions) : [];
  return {
    campaign,
    nafByNomenclature,
    nafSet: new Set(rows.map((r) => nafKey(r.code))),
    departments: [...new Set([...(c.departments ?? []), ...fromRegions])],
  };
}

export type MatchFacts = Pick<
  VeilleCompany,
  'nafCode' | 'legalFormCode' | 'department' | 'postalCode' | 'cityCode' | 'region' | 'adminStatus' | 'workforceRange' | 'creationDate'
> & { declaredActivities?: { codeApe?: string | null }[] };

/** Rapprochement d'une fiche avec les critères d'une campagne (pur, testé). */
export function matchCampaign(
  f: MatchFacts,
  rc: Pick<ResolvedCampaign, 'nafSet' | 'departments'> & { criteria: CampaignCriteria },
  now: Date,
  extra: CompanyFacts = {},
): { ok: boolean; reason: string | null } {
  const c = rc.criteria;
  const codes = [f.nafCode, ...(f.declaredActivities ?? []).map((a) => a.codeApe)].map(nafKey).filter(Boolean);
  if (!rc.nafSet.size || !codes.some((code) => rc.nafSet.has(code))) return { ok: false, reason: 'Code NAF hors campagne' };
  const geoRestricted = !c.wholeCountry && (rc.departments.length > 0 || Boolean(c.communes?.length) || Boolean(c.postalCodes?.length));
  if (geoRestricted) {
    const inDept = rc.departments.includes(f.department ?? '');
    const inCommune = (c.communes ?? []).includes(f.cityCode ?? '');
    const inCp = (c.postalCodes ?? []).includes(f.postalCode ?? '');
    if (!inDept && !inCommune && !inCp) return { ok: false, reason: 'Hors zone géographique' };
  }
  if (c.legalForms?.length && !c.legalForms.includes(f.legalFormCode ?? '')) return { ok: false, reason: 'Forme juridique exclue' };
  if (c.adminStatuses?.length && !c.adminStatuses.includes(f.adminStatus ?? '')) return { ok: false, reason: 'État administratif exclu' };
  const age = f.creationDate ? monthsBetween(f.creationDate, now) : null;
  if (c.minAgeMonths !== undefined && c.minAgeMonths !== null && (age === null || age < c.minAgeMonths)) return { ok: false, reason: 'Ancienneté insuffisante' };
  if (c.maxAgeMonths !== undefined && c.maxAgeMonths !== null && (age === null || age > c.maxAgeMonths)) return { ok: false, reason: 'Ancienneté trop élevée' };
  if (c.periodFrom && (!f.creationDate || f.creationDate < c.periodFrom)) return { ok: false, reason: 'Créée avant la période' };
  if (c.periodTo && (!f.creationDate || f.creationDate > c.periodTo)) return { ok: false, reason: 'Créée après la période' };
  const facts: CompanyFacts = {
    ...extra,
    nafCode: f.nafCode,
    legalFormCode: f.legalFormCode,
    department: f.department,
    postalCode: f.postalCode,
    region: f.region,
    adminStatus: f.adminStatus,
    workforceRange: f.workforceRange,
    ageMonths: age,
  };
  if (!matchesCommercialCriteria(facts, c.include, c.exclude)) return { ok: false, reason: 'Critères commerciaux' };
  return { ok: true, reason: null };
}

/** Faits de scoring d'une entreprise (coordonnées, événements, campagnes). */
export async function companyFacts(ctx: Ctx, company: VeilleCompany): Promise<CompanyFacts> {
  const { db } = ctx;
  const [kinds, ev, camps, est] = await Promise.all([
    db
      .selectDistinct({ kind: veilleContacts.kind })
      .from(veilleContacts)
      .where(and(eq(veilleContacts.companyId, company.id), inArray(veilleContacts.verificationStatus, ['unverified', 'verified', 'manual']))),
    db.selectDistinct({ type: veilleEvents.type }).from(veilleEvents).where(eq(veilleEvents.companyId, company.id)),
    db.select({ id: veilleCompanyCampaigns.campaignId }).from(veilleCompanyCampaigns).where(eq(veilleCompanyCampaigns.companyId, company.id)),
    db.select({ n: count() }).from(veilleEstablishments).where(eq(veilleEstablishments.companyId, company.id)),
  ]);
  const k = new Set(kinds.map((x) => x.kind));
  return {
    nafCode: company.nafCode,
    legalFormCode: company.legalFormCode,
    department: company.department,
    postalCode: company.postalCode,
    region: company.region,
    adminStatus: company.adminStatus,
    workforceRange: company.workforceRange,
    ageMonths: company.creationDate ? monthsBetween(company.creationDate, ctx.now()) : null,
    hasPhone: k.has('phone'),
    hasEmail: k.has('email'),
    hasWebsite: k.has('website'),
    establishments: est[0]?.n ?? 0,
    eventTypes: ev.map((e) => e.type),
    campaignIds: camps.map((c) => c.id),
  };
}

/** Recalcule le score (sauf score saisi manuellement). Sans critère configuré : aucun score. */
export async function rescore(ctx: Ctx, company: VeilleCompany): Promise<ScoreResult> {
  if (company.scoreManual) {
    return { score: company.score, matched: [], priorityId: company.priorityId, qualified: company.qualificationStatus === 'qualified' };
  }
  const [criteria, thresholds] = await Promise.all([ctx.db.select().from(veilleScoringCriteria), ctx.db.select().from(veilleScoringThresholds)]);
  const result = computeScore(await companyFacts(ctx, company), criteria, thresholds);
  await ctx.db
    .update(veilleCompanies)
    .set({
      score: result.score,
      priorityId: result.priorityId ?? company.priorityId,
      qualificationStatus: result.qualified === null ? 'unqualified' : result.qualified ? 'qualified' : 'not_qualified',
      updatedAt: ctx.now(),
    })
    .where(eq(veilleCompanies.id, company.id));
  return result;
}

export async function linkCompanyCampaign(ctx: Ctx, companyId: string, campaignId: string) {
  const now = ctx.now();
  await ctx.db
    .insert(veilleCompanyCampaigns)
    .values({ companyId, campaignId, firstMatchedAt: now, lastMatchedAt: now })
    .onConflictDoUpdate({ target: [veilleCompanyCampaigns.companyId, veilleCompanyCampaigns.campaignId], set: { lastMatchedAt: now } });
}

export async function linkEventCampaign(ctx: Ctx, eventId: string, campaignId: string) {
  await ctx.db.insert(veilleEventCampaigns).values({ eventId, campaignId }).onConflictDoNothing();
}

/**
 * Crée une opportunité (une seule par entreprise et événement).
 * Jamais pour une entreprise opposée à la prospection.
 */
export async function createOpportunity(
  ctx: Ctx,
  input: { company: VeilleCompany; eventId: string | null; campaign: VeilleCampaign | null; score: ScoreResult | null; userId?: string | null },
): Promise<string | null> {
  if (input.company.prospectingOptOut) return null;
  const [row] = await ctx.db
    .insert(veilleOpportunities)
    .values({
      reference: makeReference(ctx.now(), 'OP'),
      companyId: input.company.id,
      eventId: input.eventId,
      campaignId: input.campaign?.id ?? null,
      score: input.score?.score ?? input.company.score,
      priorityId: input.score?.priorityId ?? input.company.priorityId ?? input.campaign?.priorityId ?? null,
      createdById: input.userId ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: veilleOpportunities.id });
  if (row && input.eventId) {
    await ctx.db.update(veilleEvents).set({ processingStatus: 'converted', updatedAt: ctx.now() }).where(eq(veilleEvents.id, input.eventId));
  }
  return row?.id ?? null;
}

/** Décision de création automatique selon le mode de la campagne (pur, testé). */
export function shouldCreateOpportunity(mode: CampaignCriteria['opportunityMode'], score: ScoreResult, eventType: string, eventTypes: readonly string[]) {
  // Aucun type coché dans la campagne : tous les événements des sources sont retenus.
  if (eventTypes.length && !eventTypes.includes(eventType)) return false;
  if (mode === 'all_events') return true;
  if (mode === 'qualified') return score.qualified === true;
  return false;
}

export async function loadCampaign(ctx: Ctx, id: string) {
  const [c] = await ctx.db.select().from(veilleCampaigns).where(eq(veilleCampaigns.id, id));
  return c ?? null;
}
