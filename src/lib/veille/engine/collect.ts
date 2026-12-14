/**
 * Collecte initiale et synchronisation incrémentale d'une campagne.
 * Traitement par pages, avec point de reprise (curseur par source) enregistré après chaque
 * page : une tranche interrompue (limite de durée, quota, arrêt du worker) reprend où elle
 * s'était arrêtée, sans doublon (clés SIREN / SIRET / événement).
 */
import { and, eq } from 'drizzle-orm';
import { veilleCampaigns, veilleCompanies, veilleEnrichmentStates, veilleSyncStates, type VeilleCampaign, type VeilleJob } from '@/lib/db/schema';
import type { CompanyFields, CompanyRecord, CollectQuery } from '../connectors/types';
import { ConfigError } from '../connectors/types';
import type { EventType } from '../types';
import { RateLimitError } from './http';
import type { Ctx } from './context';
import { timeLeft } from './context';
import { checkpoint, FatalJobError, type JobOutcome } from './jobs';
import { loadSource, markSource, type LoadedSource } from './sources';
import { saveEvent, storeRecord } from './store';
import { createOpportunity, linkCompanyCampaign, linkEventCampaign, loadCampaign, matchCampaign, rescore, resolveCampaign, shouldCreateOpportunity, type ResolvedCampaign } from './campaign';

interface SourceProgress {
  mode: 'initial' | 'incremental';
  from: string;
  to: string;
  cursor: string | null;
  done: boolean;
  pages: number;
  fetched: number;
  error?: string;
}

interface CollectProgress extends Record<string, unknown> {
  sources: Record<string, SourceProgress>;
  stats: { fetched: number; matched: number; skipped: number; newCompanies: number; events: number; opportunities: number; lookups: number };
  notes: string[];
}

const LOOKUP_ORDER = ['insee-sirene', 'recherche-entreprises', 'inpi-rne'];
const NO_LOOKUP_NOTE = 'Aucune source de consultation par SIREN activée : les annonces sans code NAF (BODACC, différentiel RNE) ne peuvent pas être rapprochées des codes surveillés.';
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Fenêtre de collecte : jamais de valeur par défaut, la campagne doit la préciser. */
export function initialWindow(c: VeilleCampaign['criteria'], now: Date): { from: string; to: string } {
  const from = c.periodFrom ?? (c.historyDepthDays ? day(new Date(now.getTime() - c.historyDepthDays * 86400000)) : null);
  if (!from) throw new FatalJobError('Collecte initiale impossible : définissez une période ou une profondeur historique dans la campagne.');
  return { from, to: c.periodTo ?? day(now) };
}

async function scheduleEnrichment(ctx: Ctx, companyId: string, campaign: VeilleCampaign) {
  const plan = campaign.enrichment;
  if (!plan?.enabled || !plan.sources.length || !plan.targets.length) return;
  const delay = (plan.delaysHours[0] ?? 0) * 3600 * 1000;
  await ctx.db
    .insert(veilleEnrichmentStates)
    .values({ companyId, campaignId: campaign.id, plan, status: 'scheduled', nextAttemptAt: new Date(ctx.now().getTime() + delay) })
    .onConflictDoNothing();
  await ctx.db.update(veilleCompanies).set({ enrichmentStatus: 'scheduled' }).where(and(eq(veilleCompanies.id, companyId), eq(veilleCompanies.enrichmentStatus, 'none')));
}

async function processRecord(ctx: Ctx, rc: ResolvedCampaign, rec: CompanyRecord, src: SourceProgress & { key: string }, lookups: LoadedSource[], stats: CollectProgress['stats']) {
  const campaign = rc.campaign;
  const [existing] = await ctx.db.select().from(veilleCompanies).where(eq(veilleCompanies.siren, rec.siren));
  let lookupRec: { rec: CompanyRecord; key: string } | null = null;
  const hasNaf = Boolean(rec.fields.nafCode || rec.activities?.some((a) => a.codeApe) || existing?.nafCode);
  if (!hasNaf) {
    // Source sans code NAF (BODACC, différentiel RNE) : consultation d'une source qui le publie.
    for (const lk of lookups) {
      if (lk.key === src.key || !lk.connector.lookup) continue;
      const found = await lk.connector.lookup(ctx, lk, rec.siren);
      stats.lookups++;
      if (found) {
        lookupRec = { rec: found, key: lk.key };
        break;
      }
    }
  }
  const pick = <K extends keyof CompanyFields>(k: K) => (rec.fields[k] ?? lookupRec?.rec.fields[k] ?? existing?.[k as keyof typeof existing] ?? null) as CompanyFields[K] | null;
  const facts = {
    nafCode: pick('nafCode'),
    legalFormCode: pick('legalFormCode'),
    department: pick('department'),
    postalCode: pick('postalCode'),
    cityCode: pick('cityCode'),
    region: pick('region'),
    adminStatus: pick('adminStatus'),
    workforceRange: pick('workforceRange'),
    creationDate: pick('creationDate'),
    declaredActivities: [...(rec.activities ?? []), ...(lookupRec?.rec.activities ?? []), ...(existing?.declaredActivities ?? [])],
  };
  const match = matchCampaign(facts, { ...rc, criteria: campaign.criteria }, ctx.now());
  if (!match.ok && !existing) {
    stats.skipped++;
    return;
  }
  const window = { windowFrom: src.from, windowTo: src.to };
  if (lookupRec) await storeRecord(ctx, lookupRec.rec, { sourceKey: lookupRec.key });
  const stored = await storeRecord(ctx, rec, { sourceKey: src.key, ...window });
  if (!match.ok) return;
  stats.matched++;
  if (!existing) stats.newCompanies++;
  await linkCompanyCampaign(ctx, stored.company.id, campaign.id);
  const [fresh] = await ctx.db.select().from(veilleCompanies).where(eq(veilleCompanies.id, stored.company.id));
  const score = await rescore(ctx, fresh!);
  for (const ev of stored.events) {
    const saved = await saveEvent(ctx, stored.company.id, src.key, ev);
    if (saved.isNew) stats.events++;
    if (campaign.eventTypes.length && !campaign.eventTypes.includes(ev.type)) continue;
    await linkEventCampaign(ctx, saved.id, campaign.id);
    if (saved.isNew && shouldCreateOpportunity(campaign.criteria.opportunityMode, score, ev.type, campaign.eventTypes)) {
      if (await createOpportunity(ctx, { company: fresh!, eventId: saved.id, campaign, score })) stats.opportunities++;
    }
  }
  await scheduleEnrichment(ctx, stored.company.id, campaign);
}

export async function runCollect(ctx: Ctx, job: VeilleJob): Promise<JobOutcome> {
  const campaign = job.campaignId ? await loadCampaign(ctx, job.campaignId) : null;
  if (!campaign) throw new FatalJobError('Campagne introuvable.');
  if (campaign.status === 'disabled') throw new FatalJobError('Campagne désactivée.');
  if (job.trigger === 'schedule' && campaign.status !== 'active') return { done: true, progress: job.progress, result: { skipped: 'Campagne non active' } };
  if (!campaign.sources.length) throw new FatalJobError('Aucune source sélectionnée dans la campagne.');
  const rc = await resolveCampaign(ctx, campaign);
  if (!rc.nafSet.size) throw new FatalJobError('Aucun code NAF dans la campagne (codes ou groupes).');
  const now = ctx.now();
  const lease = Math.max(60, ctx.settings.technical.sliceSeconds + 60);

  const progress = (Object.keys(job.progress).length ? job.progress : { sources: {}, stats: { fetched: 0, matched: 0, skipped: 0, newCompanies: 0, events: 0, opportunities: 0, lookups: 0 }, notes: [] }) as CollectProgress;
  const loaded: LoadedSource[] = [];
  for (const key of campaign.sources) {
    const s = await loadSource(ctx, key);
    if (s) loaded.push(s);
  }
  for (const s of loaded) {
    if (progress.sources[s.key]) continue;
    if (!s.enabled || !s.connector.collectPage) {
      progress.sources[s.key] = { mode: 'initial', from: '', to: '', cursor: null, done: true, pages: 0, fetched: 0, error: s.enabled ? undefined : 'Source désactivée' };
      continue;
    }
    const [state] = await ctx.db.select().from(veilleSyncStates).where(and(eq(veilleSyncStates.campaignId, campaign.id), eq(veilleSyncStates.sourceKey, s.key)));
    const incremental = job.type === 'sync' && state?.initialDone && state.watermark;
    const win = incremental ? { from: state!.watermark!, to: now.toISOString() } : initialWindow(campaign.criteria, now);
    progress.sources[s.key] = { mode: incremental ? 'incremental' : 'initial', ...win, cursor: null, done: false, pages: 0, fetched: 0 };
  }
  // Consultation par SIREN (pour les sources sans code NAF, comme le BODACC) : toutes les sources
  // activées dans « Sources et API » qui la permettent, même si la campagne ne les interroge pas en collecte.
  const lookups: LoadedSource[] = [];
  for (const key of LOOKUP_ORDER) {
    const s = loaded.find((l) => l.key === key) ?? (await loadSource(ctx, key));
    if (s?.enabled && s.connector.lookup) lookups.push(s);
  }
  if (!lookups.length && !progress.notes.includes(NO_LOOKUP_NOTE)) progress.notes.push(NO_LOOKUP_NOTE);
  const margin = Math.min(30000, ctx.settings.technical.sliceSeconds * 250);

  for (const s of loaded) {
    const sp = progress.sources[s.key]!;
    if (sp.done) continue;
    const query: CollectQuery = {
      nafByNomenclature: rc.nafByNomenclature,
      criteria: campaign.criteria,
      eventTypes: campaign.eventTypes as EventType[],
      departments: rc.departments,
      from: sp.from,
      to: sp.to,
      mode: sp.mode,
      pageSize: Math.min(ctx.settings.technical.pageSize, s.connector.maxPageSize),
    };
    while (!sp.done) {
      if (timeLeft(ctx) < margin) return { done: false, progress };
      if ((await checkpoint(ctx, job.id, progress, lease)) === 'stop') return { done: false, progress, stopped: true };
      let page;
      try {
        page = await s.connector.collectPage!(ctx, s, query, sp.cursor);
      } catch (err) {
        if (err instanceof ConfigError) {
          sp.done = true;
          sp.error = err.message;
          await ctx.log('warn', `${s.connector.label} : ${err.message}`, undefined, s.key);
          await ctx.db
            .insert(veilleSyncStates)
            .values({ campaignId: campaign.id, sourceKey: s.key, lastRunAt: now, lastError: err.message })
            .onConflictDoUpdate({ target: [veilleSyncStates.campaignId, veilleSyncStates.sourceKey], set: { lastRunAt: now, lastError: err.message, updatedAt: now } });
          await markSource(ctx, s.key, false, err.message);
          break;
        }
        if (!(err instanceof RateLimitError)) await markSource(ctx, s.key, false, (err as Error).message);
        await checkpoint(ctx, job.id, progress, lease);
        throw err;
      }
      if (page.note && !progress.notes.includes(page.note)) {
        progress.notes.push(page.note);
        await ctx.log('warn', page.note, undefined, s.key);
      }
      for (const rec of page.records) {
        await processRecord(ctx, rc, rec, { ...sp, key: s.key }, lookups, progress.stats);
      }
      sp.pages++;
      sp.fetched += page.records.length;
      progress.stats.fetched += page.records.length;
      sp.cursor = page.nextCursor;
      if (!page.nextCursor) sp.done = true;
    }
    if (!sp.error) {
      await ctx.db
        .insert(veilleSyncStates)
        .values({ campaignId: campaign.id, sourceKey: s.key, initialDone: true, watermark: sp.to, lastRunAt: now, lastSuccessAt: ctx.now(), lastError: null })
        .onConflictDoUpdate({
          target: [veilleSyncStates.campaignId, veilleSyncStates.sourceKey],
          set: { initialDone: true, watermark: sp.to, lastRunAt: now, lastSuccessAt: ctx.now(), lastError: null, updatedAt: ctx.now() },
        });
      await markSource(ctx, s.key, true);
      await ctx.log('info', `${s.connector.label} : ${sp.fetched} enregistrement(s) lus (${sp.mode === 'initial' ? 'collecte initiale' : 'synchronisation'} du ${sp.from.slice(0, 16)} au ${sp.to.slice(0, 16)}).`, undefined, s.key);
    }
  }
  const allFailed = loaded.length > 0 && loaded.every((s) => progress.sources[s.key]?.error);
  await ctx.db
    .update(veilleCampaigns)
    .set({ lastRunAt: now, ...(allFailed ? {} : { lastSuccessAt: ctx.now() }) })
    .where(eq(veilleCampaigns.id, campaign.id));
  if (allFailed) throw new FatalJobError(`Aucune source exploitable : ${loaded.map((s) => progress.sources[s.key]?.error).join(' ; ')}`);
  return { done: true, progress, result: progress.stats };
}
