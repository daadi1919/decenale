/**
 * File de tâches persistante (PostgreSQL) :
 * - prise en charge par bail (locked_until) avec FOR UPDATE SKIP LOCKED : jamais deux
 *   exécutions simultanées d'une même tâche, reprise automatique si un processus s'arrête ;
 * - clé de dédoublonnage : une seule tâche active par campagne / entreprise ;
 * - suspension, reprise, annulation et nouvelles tentatives depuis le back-office.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { veilleJobLogs, veilleJobs, veilleWorkers, type VeilleJob } from '@/lib/db/schema';
import type { JobType } from '../types';
import type { Ctx, Db } from './context';

export class FatalJobError extends Error {}

export interface JobOutcome {
  done: boolean;
  progress: Record<string, unknown>;
  result?: Record<string, unknown>;
  /** Arrêt demandé (suspension ou annulation) : le statut n'est pas modifié. */
  stopped?: boolean;
}

export async function enqueueJob(
  db: Db,
  input: {
    type: JobType;
    campaignId?: string | null;
    companyId?: string | null;
    payload?: Record<string, unknown>;
    dedupKey?: string | null;
    trigger: 'manual' | 'schedule' | 'system';
    maxAttempts: number;
    runAfter?: Date;
    createdById?: string | null;
  },
): Promise<{ job: VeilleJob; created: boolean }> {
  const [row] = await db
    .insert(veilleJobs)
    .values({
      type: input.type,
      campaignId: input.campaignId ?? null,
      companyId: input.companyId ?? null,
      payload: input.payload ?? {},
      dedupKey: input.dedupKey ?? null,
      trigger: input.trigger,
      maxAttempts: input.maxAttempts,
      runAfter: input.runAfter ?? new Date(),
      createdById: input.createdById ?? null,
    })
    .onConflictDoNothing()
    .returning();
  if (row) return { job: row, created: true };
  const [active] = await db
    .select()
    .from(veilleJobs)
    .where(and(eq(veilleJobs.dedupKey, input.dedupKey!), inArray(veilleJobs.status, ['queued', 'running', 'paused'])));
  return { job: active!, created: false };
}

/**
 * Détection des tranches interrompues : une tâche « en cours » dont le bail a expiré n'a plus
 * de processus actif (dépassement de la durée maximale de la fonction, arrêt du worker…).
 * Elle compte comme une tentative, est journalisée, puis remise en file (reprise au dernier
 * point de sauvegarde) ou passée en échec au-delà du nombre maximal de tentatives :
 * une campagne ne peut pas rester indéfiniment « en cours ».
 */
export async function recoverStaleJobs(db: Db): Promise<{ requeued: number; failed: number }> {
  const rows = await db.execute<{ id: string; status: string; attempts: number; heartbeat_at: Date | string | null }>(sql`
    update veille_jobs set
      attempts = attempts + 1,
      status = case when attempts + 1 >= max_attempts then 'failed'::veille_job_status else 'queued'::veille_job_status end,
      finished_at = case when attempts + 1 >= max_attempts then now() else finished_at end,
      run_after = now(),
      error = case when attempts + 1 >= max_attempts
        then 'Tâche interrompue à plusieurs reprises sans pouvoir terminer sa tranche (dernière activité : ' || coalesce(to_char(heartbeat_at at time zone 'Europe/Paris', 'DD/MM/YYYY HH24:MI:SS'), 'inconnue') || ', heure de Paris). Vérifiez les journaux puis relancez.'
        else 'Tranche interrompue (durée maximale dépassée ou processus arrêté) : reprise au dernier point de sauvegarde.' end,
      locked_by = null, locked_until = null
    where status = 'running' and locked_until < now()
    returning id, status, attempts, heartbeat_at`);
  let requeued = 0;
  let failed = 0;
  for (const r of rows) {
    if (r.status === 'failed') failed++;
    else requeued++;
    await db.insert(veilleJobLogs).values({
      jobId: r.id,
      level: r.status === 'failed' ? 'error' : 'warn',
      message:
        r.status === 'failed'
          ? `Tâche interrompue à répétition (${r.attempts} tentative(s)) : passée en échec.`
          : `Tranche interrompue détectée (tentative ${r.attempts}) : la tâche reprendra au dernier point de sauvegarde.`,
      data: { lastHeartbeatAt: r.heartbeat_at ? new Date(r.heartbeat_at).toISOString() : null },
    });
  }
  return { requeued, failed };
}

/** Réserve la prochaine tâche exécutable (les tranches interrompues passent d'abord par recoverStaleJobs). */
export async function claimJob(db: Db, workerId: string, leaseSeconds: number, onlyId?: string): Promise<VeilleJob | null> {
  const filter = onlyId ? sql`and id = ${onlyId}` : sql``;
  const rows = await db.execute<{ id: string }>(sql`
    update veille_jobs set status = 'running', locked_by = ${workerId},
      locked_until = now() + (${leaseSeconds} * interval '1 second'), heartbeat_at = now(),
      started_at = coalesce(started_at, now())
    where id = (
      select id from veille_jobs
      where status = 'queued' and run_after <= now() ${filter}
      order by run_after, created_at
      limit 1
      for update skip locked
    )
    returning id`);
  const id = rows[0]?.id;
  if (!id) return null;
  const [job] = await db.select().from(veilleJobs).where(eq(veilleJobs.id, id));
  return job ?? null;
}

/** Enregistre la progression, prolonge le bail et indique si un arrêt a été demandé. */
export async function checkpoint(ctx: Ctx, jobId: string, progress: Record<string, unknown>, leaseSeconds: number): Promise<'continue' | 'stop'> {
  const [row] = await ctx.db
    .update(veilleJobs)
    .set({ progress, heartbeatAt: ctx.now(), lockedUntil: sql`now() + (${leaseSeconds} * interval '1 second')` })
    .where(and(eq(veilleJobs.id, jobId), eq(veilleJobs.lockedBy, ctx.workerId)))
    .returning({ status: veilleJobs.status });
  return row?.status === 'running' ? 'continue' : 'stop';
}

export async function finishJob(db: Db, job: VeilleJob, workerId: string, outcome: JobOutcome) {
  const own = and(eq(veilleJobs.id, job.id), eq(veilleJobs.lockedBy, workerId));
  if (outcome.stopped) {
    await db.update(veilleJobs).set({ progress: outcome.progress, lockedBy: null, lockedUntil: null }).where(own);
    return;
  }
  await db
    .update(veilleJobs)
    .set(
      outcome.done
        ? { status: 'succeeded', progress: outcome.progress, result: outcome.result ?? null, error: null, finishedAt: new Date(), lockedBy: null, lockedUntil: null }
        : // Tranche terminée proprement : le compteur d'interruptions repart de zéro.
          { status: 'queued', progress: outcome.progress, runAfter: new Date(), attempts: 0, error: null, lockedBy: null, lockedUntil: null },
    )
    .where(and(own, eq(veilleJobs.status, 'running')));
}

export async function failJob(db: Db, job: VeilleJob, workerId: string, err: unknown, retryAt?: Date): Promise<'retry' | 'failed'> {
  const own = and(eq(veilleJobs.id, job.id), eq(veilleJobs.lockedBy, workerId));
  const message = err instanceof Error ? err.message : String(err);
  if (retryAt) {
    // Quota atteint : la tâche reprend plus tard, sans consommer de tentative.
    await db
      .update(veilleJobs)
      .set({ status: 'queued', runAfter: retryAt, error: message, lockedBy: null, lockedUntil: null })
      .where(and(own, eq(veilleJobs.status, 'running')));
    return 'retry';
  }
  const attempts = job.attempts + 1;
  const fatal = err instanceof FatalJobError;
  if (!fatal && attempts < job.maxAttempts) {
    const delay = Math.min(60 * 60 * 1000, 60 * 1000 * 2 ** (attempts - 1));
    await db
      .update(veilleJobs)
      .set({ status: 'queued', attempts, runAfter: new Date(Date.now() + delay), error: message, lockedBy: null, lockedUntil: null })
      .where(and(own, eq(veilleJobs.status, 'running')));
    return 'retry';
  }
  await db.update(veilleJobs).set({ status: 'failed', attempts, error: message, finishedAt: new Date(), lockedBy: null, lockedUntil: null }).where(own);
  return 'failed';
}

export async function heartbeatWorker(db: Db, id: string, mode: string, extra: { hostname?: string; version?: string; processed?: number; error?: string | null } = {}) {
  await db
    .insert(veilleWorkers)
    .values({ id, mode, hostname: extra.hostname ?? null, version: extra.version ?? null, jobsProcessed: extra.processed ?? 0, lastError: extra.error ?? null })
    .onConflictDoUpdate({
      target: veilleWorkers.id,
      set: {
        lastHeartbeatAt: new Date(),
        ...(extra.processed ? { jobsProcessed: sql`${veilleWorkers.jobsProcessed} + ${extra.processed}` } : {}),
        ...(extra.error !== undefined ? { lastError: extra.error } : {}),
      },
    });
}
