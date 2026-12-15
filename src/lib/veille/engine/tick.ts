/**
 * Une « tranche » de traitement : planification des campagnes dues, des enrichissements dus,
 * puis exécution des tâches de la file jusqu'à la limite de temps. Appelée par
 * /api/veille/tick (déclencheur Vercel), par le back-office (« Exécuter maintenant ») et
 * par le worker externe (scripts/veille-worker.ts).
 */
import { and, eq, inArray, isNotNull, lte, or, isNull } from 'drizzle-orm';
import { veilleCampaigns, veilleEnrichmentStates, veilleJobs, veilleSyncStates, type VeilleJob } from '@/lib/db/schema';
import { nextRun } from '../schedule';
import { RateLimitError } from './http';
import type { Ctx } from './context';
import { timeLeft, withJob } from './context';
import { claimJob, enqueueJob, failJob, finishJob, recoverStaleJobs, type JobOutcome } from './jobs';
import { runCollect } from './collect';
import { runEnrich } from './enrich';
import { transferOpportunity } from './transfer';

async function runTransferJob(ctx: Ctx, job: VeilleJob): Promise<JobOutcome> {
  const ids = (job.payload.opportunityIds as string[] | undefined) ?? [];
  const progress = { ...job.progress } as { done?: string[]; results?: Record<string, number> };
  progress.done ??= [];
  progress.results ??= {};
  for (const id of ids) {
    if (progress.done.includes(id)) continue;
    if (timeLeft(ctx) < 15000) return { done: false, progress };
    const r = await transferOpportunity(ctx, id, (job.payload.userId as string | undefined) ?? null);
    progress.results[r.status] = (progress.results[r.status] ?? 0) + 1;
    progress.done.push(id);
  }
  return { done: true, progress, result: progress.results };
}

export async function runJob(ctx: Ctx, job: VeilleJob): Promise<'done' | 'continued' | 'retry' | 'failed' | 'stopped'> {
  const jctx = withJob(ctx, job.id);
  try {
    const outcome =
      job.type === 'collect' || job.type === 'sync' ? await runCollect(jctx, job) : job.type === 'enrich' ? await runEnrich(jctx, job) : await runTransferJob(jctx, job);
    await finishJob(ctx.db, job, ctx.workerId, outcome);
    if (outcome.stopped) return 'stopped';
    if (outcome.done) await jctx.log('info', 'Tâche terminée.', outcome.result);
    return outcome.done ? 'done' : 'continued';
  } catch (err) {
    const retryAt = err instanceof RateLimitError ? err.retryAt : undefined;
    await jctx.log(retryAt ? 'warn' : 'error', (err as Error).message, retryAt ? { retryAt: retryAt.toISOString() } : undefined);
    return failJob(ctx.db, job, ctx.workerId, err, retryAt);
  }
}

/** Crée les tâches des campagnes planifiées arrivées à échéance. */
export async function scheduleDue(ctx: Ctx): Promise<number> {
  const now = ctx.now();
  const due = await ctx.db
    .select()
    .from(veilleCampaigns)
    .where(and(eq(veilleCampaigns.status, 'active'), isNotNull(veilleCampaigns.schedule), or(isNull(veilleCampaigns.nextRunAt), lte(veilleCampaigns.nextRunAt, now))));
  let created = 0;
  for (const c of due) {
    const next = nextRun(c.schedule, now);
    if (c.nextRunAt === null) {
      // Première échéance : calculée, la campagne s'exécutera à cette date.
      await ctx.db.update(veilleCampaigns).set({ nextRunAt: next }).where(eq(veilleCampaigns.id, c.id));
      continue;
    }
    const states = await ctx.db.select().from(veilleSyncStates).where(eq(veilleSyncStates.campaignId, c.id));
    const initialDone = c.sources.length > 0 && c.sources.every((k) => states.some((s) => s.sourceKey === k && s.initialDone));
    const { created: isNew } = await enqueueJob(ctx.db, {
      type: initialDone ? 'sync' : 'collect',
      campaignId: c.id,
      dedupKey: `campaign:${c.id}`,
      trigger: 'schedule',
      maxAttempts: ctx.settings.technical.jobMaxAttempts,
    });
    if (isNew) created++;
    await ctx.db.update(veilleCampaigns).set({ nextRunAt: next }).where(eq(veilleCampaigns.id, c.id));
  }
  const [enrichDue] = await ctx.db
    .select({ id: veilleEnrichmentStates.companyId })
    .from(veilleEnrichmentStates)
    .where(and(eq(veilleEnrichmentStates.status, 'scheduled'), lte(veilleEnrichmentStates.nextAttemptAt, now)))
    .limit(1);
  if (enrichDue) {
    const { created: isNew } = await enqueueJob(ctx.db, { type: 'enrich', dedupKey: 'enrich:due', trigger: 'schedule', maxAttempts: ctx.settings.technical.jobMaxAttempts });
    if (isNew) created++;
  }
  return created;
}

export interface TickReport {
  scheduled: number;
  recovered: { requeued: number; failed: number };
  processed: { id: string; type: string; outcome: string }[];
}

export async function runTick(ctx: Ctx, opts: { onlyJobId?: string; schedule?: boolean } = {}): Promise<TickReport> {
  const report: TickReport = { scheduled: 0, processed: [], recovered: { requeued: 0, failed: 0 } };
  report.recovered = await recoverStaleJobs(ctx.db);
  if (opts.schedule !== false) report.scheduled = await scheduleDue(ctx);
  const lease = Math.max(60, ctx.settings.technical.sliceSeconds + 60);
  while (timeLeft(ctx) > 20000) {
    const job = await claimJob(ctx.db, ctx.workerId, lease, opts.onlyJobId);
    if (!job) break;
    const outcome = await runJob(ctx, job);
    report.processed.push({ id: job.id, type: job.type, outcome });
    if (opts.onlyJobId && outcome !== 'continued') break;
  }
  return report;
}

/** Tâches actives (pour l'affichage) — utilitaire partagé. */
export const ACTIVE_STATUSES = ['queued', 'running', 'paused'] as const;
export const activeJobsFilter = inArray(veilleJobs.status, [...ACTIVE_STATUSES]);
