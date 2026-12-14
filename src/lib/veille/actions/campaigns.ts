'use server';

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { veilleCampaignGroups, veilleCampaignNaf, veilleCampaigns, veilleSyncStates } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { splitList } from '../normalize';
import { isValidTime, nextRun } from '../schedule';
import {
  CAMPAIGN_STATUSES,
  CONTACT_KIND_VALUES,
  EVENT_TYPE_VALUES,
  OPPORTUNITY_MODES,
  RULE_OPERATORS,
  SCORING_FIELDS,
  type CampaignCriteria,
  type CampaignStatus,
  type ContactKind,
  type EnrichmentPlan,
  type OpportunityMode,
  type RuleCondition,
  type ScheduleConfig,
} from '../types';
import { connectorFor, ENRICHMENT_SOURCES } from '../connectors/registry';
import { enqueueJob } from '../engine/jobs';
import { getVeilleSettings } from '../server';
import { all, bool, guard, optInt, refresh, runAfterResponse, str, uuid } from './common';

const RULE_ROWS = 6;

function rules(fd: FormData, prefix: 'include' | 'exclude'): RuleCondition[] {
  const out: RuleCondition[] = [];
  for (let i = 0; i < RULE_ROWS; i++) {
    const field = str(fd, `${prefix}_field_${i}`);
    const operator = str(fd, `${prefix}_op_${i}`);
    if (!field || !operator) continue;
    if (!SCORING_FIELDS.some((f) => f.value === field) || !RULE_OPERATORS.some((o) => o.value === operator)) continue;
    out.push({ field: field as RuleCondition['field'], operator: operator as RuleCondition['operator'], value: str(fd, `${prefix}_value_${i}`) || undefined });
  }
  return out;
}

function parseCampaignForm(fd: FormData) {
  const errors: string[] = [];
  const name = str(fd, 'name');
  if (name.length < 2 || name.length > 160) errors.push('Nom de campagne requis (2 à 160 caractères).');
  const status = str(fd, 'status') as CampaignStatus;
  if (!CAMPAIGN_STATUSES.some((s) => s.value === status)) errors.push('Statut invalide.');
  const sources = all(fd, 'sources').filter((s) => connectorFor(s));
  const eventTypes = all(fd, 'eventTypes').filter((e) => (EVENT_TYPE_VALUES as string[]).includes(e));
  const nafIds = all(fd, 'nafCodeId').filter((x) => uuid.safeParse(x).success);
  const groupIds = all(fd, 'groupId').filter((x) => uuid.safeParse(x).success);
  const priorityId = str(fd, 'priorityId');

  const num = (k: string, min: number, max: number, label: string) => {
    const v = optInt(fd, k);
    if (v === undefined) return undefined;
    if (Number.isNaN(v) || v < min || v > max) {
      errors.push(`${label} : entier entre ${min} et ${max}.`);
      return undefined;
    }
    return v;
  };
  const date = (k: string, label: string) => {
    const v = str(fd, k);
    if (!v) return undefined;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) {
      errors.push(`${label} : date invalide.`);
      return undefined;
    }
    return v;
  };
  const opportunityMode = (str(fd, 'opportunityMode') || 'manual') as OpportunityMode;
  const criteria: CampaignCriteria = {
    wholeCountry: bool(fd, 'wholeCountry') || undefined,
    regions: splitList(str(fd, 'regions')),
    departments: splitList(str(fd, 'departments')).map((d) => d.toUpperCase()),
    communes: splitList(str(fd, 'communes')),
    postalCodes: splitList(str(fd, 'postalCodes')),
    legalForms: splitList(str(fd, 'legalForms')),
    minAgeMonths: num('minAgeMonths', 0, 1200, 'Ancienneté minimale'),
    maxAgeMonths: num('maxAgeMonths', 0, 1200, 'Ancienneté maximale'),
    periodFrom: date('periodFrom', 'Début de période'),
    periodTo: date('periodTo', 'Fin de période'),
    historyDepthDays: num('historyDepthDays', 1, 3650, 'Profondeur historique'),
    includeCorrespondences: bool(fd, 'includeCorrespondences') || undefined,
    adminStatuses: all(fd, 'adminStatuses').filter((s) => s === 'A' || s === 'C'),
    include: rules(fd, 'include'),
    exclude: rules(fd, 'exclude'),
    opportunityMode: OPPORTUNITY_MODES.some((m) => m.value === opportunityMode) ? opportunityMode : 'manual',
  };
  if (criteria.periodFrom && criteria.periodTo && criteria.periodFrom > criteria.periodTo) errors.push('La période se termine avant de commencer.');
  if (criteria.wholeCountry && (criteria.regions?.length || criteria.departments?.length || criteria.communes?.length || criteria.postalCodes?.length)) {
    errors.push('« France entière » exclut les autres critères géographiques.');
  }
  for (const d of criteria.departments ?? []) if (!/^(\d{2,3}|2A|2B)$/.test(d)) errors.push(`Département invalide : ${d}`);
  for (const r of criteria.regions ?? []) if (!/^\d{2}$/.test(r)) errors.push(`Code région invalide : ${r} (code INSEE à deux chiffres)`);
  for (const c of criteria.communes ?? []) if (!/^[0-9][0-9AB]\d{3}$/i.test(c)) errors.push(`Code commune invalide : ${c}`);
  for (const c of criteria.postalCodes ?? []) if (!/^\d{5}$/.test(c)) errors.push(`Code postal invalide : ${c}`);
  for (const c of criteria.legalForms ?? []) if (!/^\d{4}$/.test(c)) errors.push(`Catégorie juridique invalide : ${c} (code INSEE à 4 chiffres)`);

  const mode = str(fd, 'scheduleMode');
  let schedule: ScheduleConfig | null = null;
  const times = splitList(str(fd, 'scheduleTimes'));
  if (mode === 'interval') {
    const every = num('scheduleEvery', 15, 60 * 24 * 31, 'Intervalle (minutes)');
    if (every) schedule = { mode: 'interval', everyMinutes: every };
    else errors.push('Indiquez l’intervalle de la planification.');
  } else if (mode === 'daily' || mode === 'monthly') {
    if (!times.length || !times.every(isValidTime)) errors.push('Heures de planification invalides (format HH:MM).');
    const weekdays = all(fd, 'scheduleWeekdays').map(Number).filter((d) => d >= 1 && d <= 7);
    const days = splitList(str(fd, 'scheduleDays')).map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 31);
    if (mode === 'monthly' && !days.length) errors.push('Indiquez les jours du mois (1 à 31).');
    schedule = mode === 'daily' ? { mode: 'daily', times, weekdays } : { mode: 'monthly', days, times };
  } else if (mode === 'manual') schedule = { mode: 'manual' };

  let enrichment: EnrichmentPlan | null = null;
  if (bool(fd, 'enrichEnabled')) {
    const delays = splitList(str(fd, 'enrichDelays')).map(Number);
    const maxAttempts = num('enrichMaxAttempts', 1, 50, 'Nombre maximal de tentatives');
    const targets = all(fd, 'enrichTargets').filter((t): t is ContactKind => (CONTACT_KIND_VALUES as string[]).includes(t));
    const esources = all(fd, 'enrichSources').filter((s) => ENRICHMENT_SOURCES.some((e) => e.key === s));
    const stopWhen = str(fd, 'enrichStopWhen');
    const windowStart = str(fd, 'enrichWindowStart');
    const windowEnd = str(fd, 'enrichWindowEnd');
    if (!delays.length || delays.some((d) => !Number.isFinite(d) || d < 0 || d > 24 * 365)) errors.push('Délais d’enrichissement invalides (heures, séparées par des virgules).');
    if (!maxAttempts) errors.push('Indiquez le nombre maximal de tentatives d’enrichissement.');
    if (!targets.length) errors.push('Choisissez les informations recherchées par l’enrichissement.');
    if (!esources.length) errors.push('Choisissez au moins une source d’enrichissement.');
    if (stopWhen !== 'all_found' && stopWhen !== 'any_found') errors.push('Choisissez la condition d’arrêt de l’enrichissement.');
    if ((windowStart || windowEnd) && !(isValidTime(windowStart) && isValidTime(windowEnd))) errors.push('Plage horaire d’enrichissement invalide (HH:MM).');
    enrichment = {
      enabled: true,
      delaysHours: delays,
      maxAttempts: maxAttempts ?? 1,
      sources: esources,
      targets,
      stopWhen: stopWhen === 'any_found' ? 'any_found' : 'all_found',
      ...(windowStart && windowEnd ? { windowStart, windowEnd } : {}),
    };
  }
  if (status === 'active') {
    if (!nafIds.length && !groupIds.length) errors.push('Une campagne active doit cibler au moins un code NAF ou un groupe.');
    if (!sources.length) errors.push('Une campagne active doit utiliser au moins une source.');
    if (!criteria.wholeCountry && !criteria.regions?.length && !criteria.departments?.length && !criteria.communes?.length && !criteria.postalCodes?.length) {
      errors.push('Une campagne active doit préciser sa zone géographique (ou cocher « France entière »).');
    }
  }
  return {
    errors,
    data: {
      name,
      description: str(fd, 'description'),
      status,
      priorityId: uuid.safeParse(priorityId).success ? priorityId : null,
      criteria,
      sources,
      eventTypes,
      schedule,
      enrichment,
    },
    nafIds,
    groupIds,
  };
}

export async function saveCampaignAction(id: string | null, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('veille:campaigns');
  if ('error' in g) return g.error;
  if (id && !uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const { errors, data, nafIds, groupIds } = parseCampaignForm(fd);
  if (errors.length) return { ok: false, message: 'Campagne non enregistrée.', errors };
  const nextRunAt = data.status === 'active' ? nextRun(data.schedule, new Date()) : null;
  try {
    const campaignId = await db.transaction(async (tx) => {
      let cid = id;
      if (cid) await tx.update(veilleCampaigns).set({ ...data, nextRunAt, updatedAt: new Date() }).where(eq(veilleCampaigns.id, cid));
      else {
        const [row] = await tx.insert(veilleCampaigns).values({ ...data, nextRunAt, createdById: g.user.id }).returning({ id: veilleCampaigns.id });
        cid = row!.id;
      }
      await tx.delete(veilleCampaignNaf).where(eq(veilleCampaignNaf.campaignId, cid!));
      await tx.delete(veilleCampaignGroups).where(eq(veilleCampaignGroups.campaignId, cid!));
      if (nafIds.length) await tx.insert(veilleCampaignNaf).values(nafIds.map((nafCodeId) => ({ campaignId: cid!, nafCodeId })));
      if (groupIds.length) await tx.insert(veilleCampaignGroups).values(groupIds.map((groupId) => ({ campaignId: cid!, groupId })));
      return cid!;
    });
    refresh('/admin/veille/campagnes', `/admin/veille/campagnes/${campaignId}`);
    return { ok: true, message: 'Campagne enregistrée.', id: id ? undefined : campaignId };
  } catch (err) {
    const msg = (err as Error).message;
    return { ok: false, message: /unique|duplicate/i.test(msg) ? 'Une campagne porte déjà ce nom.' : msg };
  }
}

export async function setCampaignStatusAction(id: string, status: CampaignStatus): Promise<ActionResult> {
  const g = await guard('veille:campaigns');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success || !CAMPAIGN_STATUSES.some((s) => s.value === status)) return { ok: false, message: 'Données invalides.' };
  const [c] = await db.select().from(veilleCampaigns).where(eq(veilleCampaigns.id, id));
  if (!c) return { ok: false, message: 'Campagne introuvable.' };
  if (status === 'active') {
    // Contrôles identiques à l'enregistrement : la campagne doit être complète pour être activée.
    const [naf, groups] = await Promise.all([
      db.select().from(veilleCampaignNaf).where(eq(veilleCampaignNaf.campaignId, id)),
      db.select().from(veilleCampaignGroups).where(eq(veilleCampaignGroups.campaignId, id)),
    ]);
    const cr = c.criteria;
    const missing: string[] = [];
    if (!naf.length && !groups.length) missing.push('codes NAF ou groupes');
    if (!c.sources.length) missing.push('sources');
    if (!cr.wholeCountry && !cr.regions?.length && !cr.departments?.length && !cr.communes?.length && !cr.postalCodes?.length) missing.push('zone géographique');
    if (missing.length) return { ok: false, message: `Activation impossible : ${missing.join(', ')} manquant(s).` };
  }
  await db
    .update(veilleCampaigns)
    .set({ status, nextRunAt: status === 'active' ? nextRun(c.schedule, new Date()) : null, updatedAt: new Date() })
    .where(eq(veilleCampaigns.id, id));
  refresh('/admin/veille/campagnes', `/admin/veille/campagnes/${id}`);
  return { ok: true, message: 'Statut mis à jour.' };
}

export async function duplicateCampaignAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:campaigns');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const [c] = await db.select().from(veilleCampaigns).where(eq(veilleCampaigns.id, id));
  if (!c) return { ok: false, message: 'Campagne introuvable.' };
  const [naf, groups] = await Promise.all([
    db.select().from(veilleCampaignNaf).where(eq(veilleCampaignNaf.campaignId, id)),
    db.select().from(veilleCampaignGroups).where(eq(veilleCampaignGroups.campaignId, id)),
  ]);
  const [copy] = await db
    .insert(veilleCampaigns)
    .values({
      name: `${c.name} (copie ${new Date().toLocaleString('fr-FR')})`,
      description: c.description,
      status: 'draft',
      priorityId: c.priorityId,
      criteria: c.criteria,
      sources: c.sources,
      eventTypes: c.eventTypes,
      schedule: c.schedule,
      enrichment: c.enrichment,
      createdById: g.user.id,
    })
    .returning({ id: veilleCampaigns.id });
  if (naf.length) await db.insert(veilleCampaignNaf).values(naf.map((n) => ({ campaignId: copy!.id, nafCodeId: n.nafCodeId })));
  if (groups.length) await db.insert(veilleCampaignGroups).values(groups.map((n) => ({ campaignId: copy!.id, groupId: n.groupId })));
  refresh('/admin/veille/campagnes');
  return { ok: true, message: 'Campagne dupliquée en brouillon.', id: copy!.id };
}

export async function deleteCampaignAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:campaigns');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  // Les entreprises, événements et opportunités sont conservés (liens retirés).
  await db.delete(veilleCampaigns).where(eq(veilleCampaigns.id, id));
  refresh('/admin/veille/campagnes');
  return { ok: true, message: 'Campagne supprimée. Les entreprises et opportunités collectées sont conservées.' };
}

/** Lance une collecte (initiale) ou une synchronisation, puis exécute une tranche après la réponse. */
export async function runCampaignAction(id: string, kind: 'collect' | 'sync'): Promise<ActionResult> {
  const g = await guard('veille:run');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const [c] = await db.select().from(veilleCampaigns).where(eq(veilleCampaigns.id, id));
  if (!c) return { ok: false, message: 'Campagne introuvable.' };
  if (c.status === 'disabled') return { ok: false, message: 'Campagne désactivée.' };
  if (kind === 'sync') {
    const states = await db.select().from(veilleSyncStates).where(eq(veilleSyncStates.campaignId, id));
    if (!states.some((s) => s.initialDone)) return { ok: false, message: 'Lancez d’abord une collecte initiale.' };
  }
  const settings = await getVeilleSettings();
  const { job, created } = await enqueueJob(db, { type: kind, campaignId: id, dedupKey: `campaign:${id}`, trigger: 'manual', maxAttempts: settings.technical.jobMaxAttempts, createdById: g.user.id });
  if (created) runAfterResponse(job.id);
  refresh('/admin/veille/campagnes', `/admin/veille/campagnes/${id}`, '/admin/veille/journaux');
  return { ok: true, message: created ? 'Tâche créée : traitement lancé en arrière-plan.' : 'Une tâche est déjà en cours pour cette campagne.' };
}
