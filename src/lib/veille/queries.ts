import 'server-only';
/** Lectures du back-office de veille (listes filtrées, fiches, indicateurs). */
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { db } from '@/lib/db';
import {
  leads,
  nafCodes,
  nafNomenclatures,
  veilleCampaignGroups,
  veilleCampaignNaf,
  veilleCampaigns,
  veilleCompanies,
  veilleCompanyCampaigns,
  veilleCompanyHistory,
  veilleContacts,
  veilleEnrichmentAttempts,
  veilleEnrichmentStates,
  veilleEstablishments,
  veilleEventCampaigns,
  veilleEvents,
  veilleGroupNaf,
  veilleGroups,
  veilleJobLogs,
  veilleJobs,
  veilleMandates,
  veilleOpportunities,
  veilleOpportunityStatuses,
  veillePeople,
  veillePriorities,
  veilleScoringCriteria,
  veilleScoringThresholds,
  veilleSources,
  veilleSourceUsage,
  veilleSyncStates,
  veilleWatchedNaf,
  veilleWorkers,
} from '@/lib/db/schema';

export const PAGE_SIZE = 25;
type SP = Record<string, string | string[] | undefined>;
export const one = (sp: SP, k: string) => {
  const v = sp[k];
  return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
};
export const pageOf = (sp: SP) => Math.max(1, Number(one(sp, 'page')) || 1);
const isUuid = (v?: string) => Boolean(v && /^[0-9a-f-]{36}$/i.test(v));
const like = (q: string) => `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;

/* ───── Référentiels ───── */

export const listPriorities = () => db.select().from(veillePriorities).orderBy(asc(veillePriorities.rank), asc(veillePriorities.label));
export const listStatuses = () => db.select().from(veilleOpportunityStatuses).orderBy(asc(veilleOpportunityStatuses.position), asc(veilleOpportunityStatuses.label));
export const listCampaignsLite = () => db.select({ id: veilleCampaigns.id, name: veilleCampaigns.name, status: veilleCampaigns.status }).from(veilleCampaigns).orderBy(asc(veilleCampaigns.name));
export const listNomenclatures = async () => {
  const rows = await db
    .select({ n: nafNomenclatures, codes: count(nafCodes.id) })
    .from(nafNomenclatures)
    .leftJoin(nafCodes, eq(nafCodes.nomenclatureId, nafNomenclatures.id))
    .groupBy(nafNomenclatures.id)
    .orderBy(asc(nafNomenclatures.key));
  return rows;
};

export async function listWatchedNaf() {
  return db
    .select({ w: veilleWatchedNaf, code: nafCodes.code, label: nafCodes.label, level: nafCodes.level, nomenclature: nafNomenclatures.key, nomenclatureLabel: nafNomenclatures.label, codeId: nafCodes.id })
    .from(veilleWatchedNaf)
    .innerJoin(nafCodes, eq(nafCodes.id, veilleWatchedNaf.nafCodeId))
    .innerJoin(nafNomenclatures, eq(nafNomenclatures.id, nafCodes.nomenclatureId))
    .orderBy(asc(nafNomenclatures.key), asc(nafCodes.code));
}

export async function searchNafCodes(sp: SP) {
  const q = one(sp, 'q');
  const nom = one(sp, 'nomenclature');
  const page = pageOf(sp);
  const conds: SQL[] = [];
  if (q) conds.push(or(ilike(nafCodes.code, like(q)), ilike(nafCodes.label, like(q)))!);
  if (isUuid(nom)) conds.push(eq(nafCodes.nomenclatureId, nom!));
  const where = conds.length ? and(...conds) : undefined;
  const [rows, [t]] = await Promise.all([
    db
      .select({ c: nafCodes, nomenclature: nafNomenclatures.key, watched: veilleWatchedNaf.id })
      .from(nafCodes)
      .innerJoin(nafNomenclatures, eq(nafNomenclatures.id, nafCodes.nomenclatureId))
      .leftJoin(veilleWatchedNaf, eq(veilleWatchedNaf.nafCodeId, nafCodes.id))
      .where(where)
      .orderBy(asc(nafNomenclatures.key), asc(nafCodes.code))
      .limit(50)
      .offset((page - 1) * 50),
    db.select({ n: count() }).from(nafCodes).where(where),
  ]);
  return { rows, total: t?.n ?? 0, page, q, nomenclature: nom };
}

export async function correspondencesFor(codeIds: string[]) {
  if (!codeIds.length) return [];
  const ids = sql.join(codeIds.map((id) => sql`${id}::uuid`), sql`, `);
  return db.execute<{ from_code: string; to_code: string; kind: string | null }>(sql`
    select f.code as from_code, t.code as to_code, c.kind
    from naf_correspondences c join naf_codes f on f.id = c.from_code_id join naf_codes t on t.id = c.to_code_id
    where c.from_code_id in (${ids}) or c.to_code_id in (${ids})
    order by f.code limit 500`);
}

/* ───── Groupes et campagnes ───── */

export async function listGroups() {
  return db
    .select({ g: veilleGroups, codes: count(veilleGroupNaf.nafCodeId) })
    .from(veilleGroups)
    .leftJoin(veilleGroupNaf, eq(veilleGroupNaf.groupId, veilleGroups.id))
    .groupBy(veilleGroups.id)
    .orderBy(asc(veilleGroups.name));
}

export async function getGroup(id: string) {
  if (!isUuid(id)) return null;
  const [g] = await db.select().from(veilleGroups).where(eq(veilleGroups.id, id));
  if (!g) return null;
  const codes = await db.select({ id: veilleGroupNaf.nafCodeId }).from(veilleGroupNaf).where(eq(veilleGroupNaf.groupId, id));
  return { group: g, codeIds: codes.map((c) => c.id) };
}

export async function listCampaigns() {
  const rows = await db
    .select({ c: veilleCampaigns, companies: sql<number>`(select count(*)::int from veille_company_campaigns cc where cc.campaign_id = ${veilleCampaigns.id})` })
    .from(veilleCampaigns)
    .orderBy(asc(veilleCampaigns.name));
  return rows;
}

export async function getCampaign(id: string) {
  if (!isUuid(id)) return null;
  const [c] = await db.select().from(veilleCampaigns).where(eq(veilleCampaigns.id, id));
  if (!c) return null;
  const [naf, groups, states, jobs] = await Promise.all([
    db.select({ id: veilleCampaignNaf.nafCodeId }).from(veilleCampaignNaf).where(eq(veilleCampaignNaf.campaignId, id)),
    db.select({ id: veilleCampaignGroups.groupId }).from(veilleCampaignGroups).where(eq(veilleCampaignGroups.campaignId, id)),
    db.select().from(veilleSyncStates).where(eq(veilleSyncStates.campaignId, id)),
    db.select().from(veilleJobs).where(eq(veilleJobs.campaignId, id)).orderBy(desc(veilleJobs.createdAt)).limit(10),
  ]);
  // Totaux mesurés en base pour les entreprises rattachées à la campagne (collecte et enrichissement confondus).
  const [totals] = await db.execute<{ companies: number; people: number; phones: number; emails: number }>(sql`
    select
      (select count(*)::int from veille_company_campaigns cc where cc.campaign_id = ${id}) as companies,
      (select count(distinct m.person_id)::int from veille_mandates m join veille_company_campaigns cc on cc.company_id = m.company_id where cc.campaign_id = ${id}) as people,
      (select count(*)::int from veille_contacts k join veille_company_campaigns cc on cc.company_id = k.company_id where cc.campaign_id = ${id} and k.kind = 'phone') as phones,
      (select count(*)::int from veille_contacts k join veille_company_campaigns cc on cc.company_id = k.company_id where cc.campaign_id = ${id} and k.kind = 'email') as emails`);
  return { campaign: c, nafIds: naf.map((n) => n.id), groupIds: groups.map((g) => g.id), states, jobs, totals: totals ?? { companies: 0, people: 0, phones: 0, emails: 0 } };
}

/* ───── Entreprises ───── */

export function parseCompanyFilters(sp: SP) {
  return {
    q: one(sp, 'q'),
    naf: one(sp, 'naf'),
    dept: one(sp, 'dept'),
    campaign: one(sp, 'campagne'),
    enrichment: one(sp, 'enrichissement'),
    qualification: one(sp, 'qualification'),
    optout: one(sp, 'opposition'),
    contact: one(sp, 'coordonnees'),
    page: pageOf(sp),
  };
}
export type CompanyFilters = ReturnType<typeof parseCompanyFilters>;

export function companyWhere(f: CompanyFilters) {
  const conds: SQL[] = [];
  if (f.q) conds.push(or(ilike(veilleCompanies.name, like(f.q)), ilike(veilleCompanies.commercialName, like(f.q)), eq(veilleCompanies.siren, f.q.replace(/\s/g, '')), ilike(veilleCompanies.city, like(f.q)))!);
  if (f.naf) conds.push(ilike(veilleCompanies.nafCode, `${f.naf.replace(/[%_]/g, '')}%`));
  if (f.dept) conds.push(eq(veilleCompanies.department, f.dept.toUpperCase()));
  if (isUuid(f.campaign)) conds.push(sql`exists (select 1 from veille_company_campaigns cc where cc.company_id = ${veilleCompanies.id} and cc.campaign_id = ${f.campaign})`);
  if (f.enrichment) conds.push(eq(veilleCompanies.enrichmentStatus, f.enrichment));
  if (f.qualification) conds.push(eq(veilleCompanies.qualificationStatus, f.qualification));
  if (f.optout === 'oui') conds.push(eq(veilleCompanies.prospectingOptOut, true));
  if (f.optout === 'non') conds.push(eq(veilleCompanies.prospectingOptOut, false));
  if (f.contact && ['phone', 'email', 'website'].includes(f.contact)) {
    conds.push(sql`exists (select 1 from veille_contacts k where k.company_id = ${veilleCompanies.id} and k.kind = ${f.contact} and k.verification_status <> 'invalid')`);
  }
  return conds.length ? and(...conds) : undefined;
}

export async function listCompanies(f: CompanyFilters) {
  const where = companyWhere(f);
  const [rows, [t]] = await Promise.all([
    db
      .select({
        c: veilleCompanies,
        priority: veillePriorities.label,
        priorityColor: veillePriorities.color,
        contacts: sql<string[]>`(select coalesce(array_agg(distinct k.kind), '{}') from veille_contacts k where k.company_id = ${veilleCompanies.id} and k.verification_status <> 'invalid')`,
      })
      .from(veilleCompanies)
      .leftJoin(veillePriorities, eq(veillePriorities.id, veilleCompanies.priorityId))
      .where(where)
      .orderBy(desc(veilleCompanies.firstDetectedAt))
      .limit(PAGE_SIZE)
      .offset((f.page - 1) * PAGE_SIZE),
    db.select({ n: count() }).from(veilleCompanies).where(where),
  ]);
  return { rows, total: t?.n ?? 0 };
}

export async function getCompany(id: string) {
  if (!isUuid(id)) return null;
  const [c] = await db.select().from(veilleCompanies).where(eq(veilleCompanies.id, id));
  if (!c) return null;
  const [establishments, people, contacts, events, campaigns, history, enrichment, attempts, opportunities, existingLeads] = await Promise.all([
    db.select().from(veilleEstablishments).where(eq(veilleEstablishments.companyId, id)).orderBy(desc(veilleEstablishments.isHead), asc(veilleEstablishments.siret)),
    db
      .select({ p: veillePeople, m: veilleMandates })
      .from(veilleMandates)
      .innerJoin(veillePeople, eq(veillePeople.id, veilleMandates.personId))
      .where(eq(veilleMandates.companyId, id))
      .orderBy(asc(veilleMandates.status), asc(veillePeople.lastName)),
    db.select().from(veilleContacts).where(eq(veilleContacts.companyId, id)).orderBy(asc(veilleContacts.kind), desc(veilleContacts.confidence)),
    db.select().from(veilleEvents).where(eq(veilleEvents.companyId, id)).orderBy(desc(veilleEvents.detectedAt)).limit(100),
    db
      .select({ id: veilleCampaigns.id, name: veilleCampaigns.name, first: veilleCompanyCampaigns.firstMatchedAt, last: veilleCompanyCampaigns.lastMatchedAt })
      .from(veilleCompanyCampaigns)
      .innerJoin(veilleCampaigns, eq(veilleCampaigns.id, veilleCompanyCampaigns.campaignId))
      .where(eq(veilleCompanyCampaigns.companyId, id)),
    db.select().from(veilleCompanyHistory).where(eq(veilleCompanyHistory.companyId, id)).orderBy(desc(veilleCompanyHistory.changedAt)).limit(100),
    db.select().from(veilleEnrichmentStates).where(eq(veilleEnrichmentStates.companyId, id)),
    db.select().from(veilleEnrichmentAttempts).where(eq(veilleEnrichmentAttempts.companyId, id)).orderBy(desc(veilleEnrichmentAttempts.startedAt)).limit(50),
    db
      .select({ o: veilleOpportunities, status: veilleOpportunityStatuses.label })
      .from(veilleOpportunities)
      .leftJoin(veilleOpportunityStatuses, eq(veilleOpportunityStatuses.id, veilleOpportunities.statusId))
      .where(eq(veilleOpportunities.companyId, id))
      .orderBy(desc(veilleOpportunities.createdAt)),
    db
      .select({ id: leads.id, reference: leads.reference, origin: leads.origin, status: leads.status, createdAt: leads.createdAt })
      .from(leads)
      .where(and(eq(leads.siren, c.siren), isNull(leads.anonymizedAt)))
      .orderBy(desc(leads.createdAt)),
  ]);
  return { company: c, establishments, people, contacts, events, campaigns, history, enrichment: enrichment[0] ?? null, attempts, opportunities, existingLeads };
}

/* ───── Événements ───── */

export function parseEventFilters(sp: SP) {
  return { type: one(sp, 'type'), source: one(sp, 'source'), campaign: one(sp, 'campagne'), status: one(sp, 'statut'), from: one(sp, 'du'), to: one(sp, 'au'), q: one(sp, 'q'), page: pageOf(sp) };
}
export async function listEvents(f: ReturnType<typeof parseEventFilters>) {
  const conds: SQL[] = [];
  if (f.type) conds.push(eq(veilleEvents.type, f.type));
  if (f.source) conds.push(eq(veilleEvents.sourceKey, f.source));
  if (f.status) conds.push(eq(veilleEvents.processingStatus, f.status));
  if (f.from && /^\d{4}-\d{2}-\d{2}$/.test(f.from)) conds.push(gte(veilleEvents.detectedAt, new Date(`${f.from}T00:00:00Z`)));
  if (f.to && /^\d{4}-\d{2}-\d{2}$/.test(f.to)) conds.push(lte(veilleEvents.detectedAt, new Date(`${f.to}T23:59:59Z`)));
  if (isUuid(f.campaign)) conds.push(inArray(veilleEvents.id, db.select({ id: veilleEventCampaigns.eventId }).from(veilleEventCampaigns).where(eq(veilleEventCampaigns.campaignId, f.campaign!))));
  if (f.q) conds.push(or(ilike(veilleCompanies.name, like(f.q)), eq(veilleCompanies.siren, f.q.replace(/\s/g, '')))!);
  const where = conds.length ? and(...conds) : undefined;
  const [rows, [t]] = await Promise.all([
    db
      .select({ e: veilleEvents, company: veilleCompanies.name, siren: veilleCompanies.siren, optOut: veilleCompanies.prospectingOptOut })
      .from(veilleEvents)
      .innerJoin(veilleCompanies, eq(veilleCompanies.id, veilleEvents.companyId))
      .where(where)
      .orderBy(desc(veilleEvents.detectedAt))
      .limit(PAGE_SIZE)
      .offset((f.page - 1) * PAGE_SIZE),
    db.select({ n: count() }).from(veilleEvents).innerJoin(veilleCompanies, eq(veilleCompanies.id, veilleEvents.companyId)).where(where),
  ]);
  return { rows, total: t?.n ?? 0 };
}

/* ───── Opportunités ───── */

export function parseOpportunityFilters(sp: SP) {
  return { status: one(sp, 'statut'), priority: one(sp, 'priorite'), campaign: one(sp, 'campagne'), transfer: one(sp, 'transfert'), q: one(sp, 'q'), view: one(sp, 'vue') === 'kanban' ? 'kanban' : 'table', page: pageOf(sp) };
}
export type OpportunityFilters = ReturnType<typeof parseOpportunityFilters>;

export function opportunityWhere(f: OpportunityFilters) {
  const conds: SQL[] = [];
  if (f.status === 'aucun') conds.push(isNull(veilleOpportunities.statusId));
  else if (isUuid(f.status)) conds.push(eq(veilleOpportunities.statusId, f.status!));
  if (isUuid(f.priority)) conds.push(eq(veilleOpportunities.priorityId, f.priority!));
  if (isUuid(f.campaign)) conds.push(eq(veilleOpportunities.campaignId, f.campaign!));
  if (f.transfer) conds.push(eq(veilleOpportunities.transferStatus, f.transfer));
  if (f.q) conds.push(or(ilike(veilleCompanies.name, like(f.q)), eq(veilleCompanies.siren, f.q.replace(/\s/g, '')), ilike(veilleOpportunities.reference, like(f.q)))!);
  return conds.length ? and(...conds) : undefined;
}

export async function listOpportunities(f: OpportunityFilters, all = false) {
  const where = opportunityWhere(f);
  const base = db
    .select({
      o: veilleOpportunities,
      company: veilleCompanies.name,
      siren: veilleCompanies.siren,
      city: veilleCompanies.city,
      optOut: veilleCompanies.prospectingOptOut,
      eventType: veilleEvents.type,
      eventDate: veilleEvents.effectiveDate,
      campaign: veilleCampaigns.name,
      priority: veillePriorities.label,
      priorityColor: veillePriorities.color,
      status: veilleOpportunityStatuses.label,
      leadRef: leads.reference,
    })
    .from(veilleOpportunities)
    .innerJoin(veilleCompanies, eq(veilleCompanies.id, veilleOpportunities.companyId))
    .leftJoin(veilleEvents, eq(veilleEvents.id, veilleOpportunities.eventId))
    .leftJoin(veilleCampaigns, eq(veilleCampaigns.id, veilleOpportunities.campaignId))
    .leftJoin(veillePriorities, eq(veillePriorities.id, veilleOpportunities.priorityId))
    .leftJoin(veilleOpportunityStatuses, eq(veilleOpportunityStatuses.id, veilleOpportunities.statusId))
    .leftJoin(leads, eq(leads.id, veilleOpportunities.leadId))
    .where(where)
    .orderBy(desc(veilleOpportunities.createdAt));
  const [rows, [t]] = await Promise.all([
    all ? base.limit(500) : base.limit(PAGE_SIZE).offset((f.page - 1) * PAGE_SIZE),
    db.select({ n: count() }).from(veilleOpportunities).innerJoin(veilleCompanies, eq(veilleCompanies.id, veilleOpportunities.companyId)).where(where),
  ]);
  return { rows, total: t?.n ?? 0 };
}

export async function getOpportunity(id: string) {
  if (!isUuid(id)) return null;
  const [row] = await db
    .select({ o: veilleOpportunities, c: veilleCompanies, e: veilleEvents, campaign: veilleCampaigns.name, lead: { id: leads.id, reference: leads.reference, origin: leads.origin } })
    .from(veilleOpportunities)
    .innerJoin(veilleCompanies, eq(veilleCompanies.id, veilleOpportunities.companyId))
    .leftJoin(veilleEvents, eq(veilleEvents.id, veilleOpportunities.eventId))
    .leftJoin(veilleCampaigns, eq(veilleCampaigns.id, veilleOpportunities.campaignId))
    .leftJoin(leads, eq(leads.id, veilleOpportunities.leadId))
    .where(eq(veilleOpportunities.id, id));
  return row ?? null;
}

/* ───── Enrichissement, sources, tâches, journaux ───── */

export async function listEnrichment(sp: SP) {
  const status = one(sp, 'statut');
  const page = pageOf(sp);
  const where = status ? eq(veilleEnrichmentStates.status, status) : undefined;
  const [rows, [t], byStatus] = await Promise.all([
    db
      .select({ s: veilleEnrichmentStates, company: veilleCompanies.name, siren: veilleCompanies.siren, campaign: veilleCampaigns.name })
      .from(veilleEnrichmentStates)
      .innerJoin(veilleCompanies, eq(veilleCompanies.id, veilleEnrichmentStates.companyId))
      .leftJoin(veilleCampaigns, eq(veilleCampaigns.id, veilleEnrichmentStates.campaignId))
      .where(where)
      .orderBy(asc(veilleEnrichmentStates.nextAttemptAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ n: count() }).from(veilleEnrichmentStates).where(where),
    db.select({ status: veilleEnrichmentStates.status, n: count() }).from(veilleEnrichmentStates).groupBy(veilleEnrichmentStates.status),
  ]);
  return { rows, total: t?.n ?? 0, byStatus, page, status };
}

export async function listSourcesState() {
  const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const [rows, usage] = await Promise.all([
    db.select().from(veilleSources),
    db
      .select({ key: veilleSourceUsage.sourceKey, requests: sql<number>`sum(${veilleSourceUsage.requests})::int`, errors: sql<number>`sum(${veilleSourceUsage.errors})::int`, ms: sql<number>`sum(${veilleSourceUsage.durationMs})::bigint` })
      .from(veilleSourceUsage)
      .where(gte(veilleSourceUsage.day, since))
      .groupBy(veilleSourceUsage.sourceKey),
  ]);
  return { rows, usage };
}

export async function listJobs(sp: SP) {
  const status = one(sp, 'statut');
  const type = one(sp, 'type');
  const page = pageOf(sp);
  const conds: SQL[] = [];
  if (status) conds.push(sql`${veilleJobs.status} = ${status}`);
  if (type) conds.push(sql`${veilleJobs.type} = ${type}`);
  const where = conds.length ? and(...conds) : undefined;
  const [rows, [t], workers] = await Promise.all([
    db
      .select({ j: veilleJobs, campaign: veilleCampaigns.name, company: veilleCompanies.name })
      .from(veilleJobs)
      .leftJoin(veilleCampaigns, eq(veilleCampaigns.id, veilleJobs.campaignId))
      .leftJoin(veilleCompanies, eq(veilleCompanies.id, veilleJobs.companyId))
      .where(where)
      .orderBy(desc(veilleJobs.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ n: count() }).from(veilleJobs).where(where),
    db.select().from(veilleWorkers).orderBy(desc(veilleWorkers.lastHeartbeatAt)).limit(10),
  ]);
  return { rows, total: t?.n ?? 0, workers, page, status, type };
}

export async function listLogs(sp: SP) {
  const job = one(sp, 'tache');
  const level = one(sp, 'niveau');
  const conds: SQL[] = [];
  if (isUuid(job)) conds.push(eq(veilleJobLogs.jobId, job!));
  if (level) conds.push(eq(veilleJobLogs.level, level));
  return db
    .select()
    .from(veilleJobLogs)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(veilleJobLogs.createdAt))
    .limit(200);
}

export async function scoringConfig() {
  const [criteria, thresholds] = await Promise.all([
    db.select().from(veilleScoringCriteria).orderBy(asc(veilleScoringCriteria.name)),
    db.select().from(veilleScoringThresholds).orderBy(desc(veilleScoringThresholds.minScore)),
  ]);
  return { criteria, thresholds };
}

/* ───── Tableau de bord et statistiques ───── */

export async function dashboardStats() {
  const d7 = sql`now() - interval '7 days'`;
  const [[companies], [companies7], [events7], [opps], [oppsOpen], [transferred], leadsByOrigin, [activeJobs], [failedJobs], [campaignsActive], sources, recentEvents] = await Promise.all([
    db.select({ n: count() }).from(veilleCompanies),
    db.select({ n: count() }).from(veilleCompanies).where(gte(veilleCompanies.firstDetectedAt, d7)),
    db.select({ n: count() }).from(veilleEvents).where(gte(veilleEvents.detectedAt, d7)),
    db.select({ n: count() }).from(veilleOpportunities),
    db.select({ n: count() }).from(veilleOpportunities).where(eq(veilleOpportunities.transferStatus, 'not_transferred')),
    db.select({ n: count() }).from(veilleOpportunities).where(sql`${veilleOpportunities.transferStatus} <> 'not_transferred'`),
    db.select({ origin: leads.origin, n: count() }).from(leads).where(isNull(leads.anonymizedAt)).groupBy(leads.origin),
    db.select({ n: count() }).from(veilleJobs).where(inArray(veilleJobs.status, ['queued', 'running'])),
    db.select({ n: count() }).from(veilleJobs).where(and(eq(veilleJobs.status, 'failed'), gte(veilleJobs.createdAt, d7))),
    db.select({ n: count() }).from(veilleCampaigns).where(eq(veilleCampaigns.status, 'active')),
    db.select({ key: veilleSources.key, name: veilleSources.name, enabled: veilleSources.enabled, lastSuccessAt: veilleSources.lastSuccessAt, lastErrorAt: veilleSources.lastErrorAt, lastError: veilleSources.lastError }).from(veilleSources),
    db
      .select({ e: veilleEvents, company: veilleCompanies.name })
      .from(veilleEvents)
      .innerJoin(veilleCompanies, eq(veilleCompanies.id, veilleEvents.companyId))
      .orderBy(desc(veilleEvents.detectedAt))
      .limit(8),
  ]);
  return {
    companies: companies?.n ?? 0,
    companies7: companies7?.n ?? 0,
    events7: events7?.n ?? 0,
    opportunities: opps?.n ?? 0,
    opportunitiesOpen: oppsOpen?.n ?? 0,
    transferred: transferred?.n ?? 0,
    inbound: leadsByOrigin.find((l) => l.origin === 'inbound')?.n ?? 0,
    outbound: leadsByOrigin.find((l) => l.origin === 'outbound')?.n ?? 0,
    activeJobs: activeJobs?.n ?? 0,
    failedJobs: failedJobs?.n ?? 0,
    campaignsActive: campaignsActive?.n ?? 0,
    sources,
    recentEvents,
  };
}

export async function statistics(sp: SP) {
  const months = Math.min(24, Math.max(1, Number(one(sp, 'mois')) || 6));
  const since = sql`date_trunc('month', now()) - (${months - 1} * interval '1 month')`;
  const month = (col: SQL | AnyPgColumn) => sql<string>`to_char(date_trunc('month', ${col}), 'YYYY-MM')`;
  const [leadsMonthly, leadsStatus, companiesMonthly, eventsByType, oppsByTransfer, oppsByCampaign, oppsByStatus, usage] = await Promise.all([
    db
      .select({ m: month(leads.createdAt), origin: leads.origin, n: count() })
      .from(leads)
      .where(gte(leads.createdAt, since))
      .groupBy(sql`1`, leads.origin)
      .orderBy(sql`1`),
    db.select({ origin: leads.origin, status: leads.status, n: count() }).from(leads).where(gte(leads.createdAt, since)).groupBy(leads.origin, leads.status),
    db.select({ m: month(veilleCompanies.firstDetectedAt), n: count() }).from(veilleCompanies).where(gte(veilleCompanies.firstDetectedAt, since)).groupBy(sql`1`).orderBy(sql`1`),
    db.select({ type: veilleEvents.type, n: count() }).from(veilleEvents).where(gte(veilleEvents.detectedAt, since)).groupBy(veilleEvents.type).orderBy(desc(count())),
    db.select({ status: veilleOpportunities.transferStatus, n: count() }).from(veilleOpportunities).where(gte(veilleOpportunities.createdAt, since)).groupBy(veilleOpportunities.transferStatus),
    db
      .select({ campaign: veilleCampaigns.name, n: count(), transferred: sql<number>`count(*) filter (where ${veilleOpportunities.transferStatus} <> 'not_transferred')::int` })
      .from(veilleOpportunities)
      .leftJoin(veilleCampaigns, eq(veilleCampaigns.id, veilleOpportunities.campaignId))
      .where(gte(veilleOpportunities.createdAt, since))
      .groupBy(veilleCampaigns.name),
    db
      .select({ status: veilleOpportunityStatuses.label, n: count() })
      .from(veilleOpportunities)
      .leftJoin(veilleOpportunityStatuses, eq(veilleOpportunityStatuses.id, veilleOpportunities.statusId))
      .where(gte(veilleOpportunities.createdAt, since))
      .groupBy(veilleOpportunityStatuses.label),
    db
      .select({ key: veilleSourceUsage.sourceKey, requests: sql<number>`sum(${veilleSourceUsage.requests})::int`, errors: sql<number>`sum(${veilleSourceUsage.errors})::int`, results: sql<number>`sum(${veilleSourceUsage.results})::int` })
      .from(veilleSourceUsage)
      .where(sql`${veilleSourceUsage.day} >= (${since})::date`)
      .groupBy(veilleSourceUsage.sourceKey),
  ]);
  return { months, leadsMonthly, leadsStatus, companiesMonthly, eventsByType, oppsByTransfer, oppsByCampaign, oppsByStatus, usage };
}
