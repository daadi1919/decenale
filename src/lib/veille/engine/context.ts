/**
 * Contexte d'exécution du moteur. Le moteur n'importe ni `server-only` ni le client
 * Next.js : la même logique tourne dans une fonction Vercel (/api/veille/tick), depuis
 * une action du back-office ou dans le worker externe (scripts/veille-worker.ts).
 */
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type * as schema from '@/lib/db/schema';
import { veilleJobLogs } from '@/lib/db/schema';
import type { VeilleSettings } from '../settings';

export type Db = PostgresJsDatabase<typeof schema>;
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface Ctx {
  db: Db;
  settings: VeilleSettings;
  workerId: string;
  /** Instant (ms) au-delà duquel la tranche en cours doit s'arrêter proprement. */
  deadline: number;
  jobId?: string;
  /** Compteurs techniques de la tâche en cours (requêtes envoyées, erreurs HTTP ou réseau). */
  metrics: { requests: number; errors: number };
  fetchImpl: typeof fetch;
  now(): Date;
  log(level: LogLevel, message: string, data?: Record<string, unknown>, sourceKey?: string): Promise<void>;
}

export function createCtx(opts: { db: Db; settings: VeilleSettings; workerId: string; budgetMs: number; fetchImpl?: typeof fetch; jobId?: string }): Ctx {
  const ctx: Ctx = {
    db: opts.db,
    settings: opts.settings,
    workerId: opts.workerId,
    deadline: Date.now() + opts.budgetMs,
    jobId: opts.jobId,
    metrics: { requests: 0, errors: 0 },
    fetchImpl: opts.fetchImpl ?? fetch,
    now: () => new Date(),
    async log(level, message, data, sourceKey) {
      if (level === 'error') console.error(`[veille] ${message}`, data ?? '');
      try {
        await opts.db.insert(veilleJobLogs).values({ jobId: ctx.jobId ?? null, level, message: message.slice(0, 2000), data: data ?? null, sourceKey: sourceKey ?? null });
      } catch (err) {
        console.error('[veille] journal indisponible', err);
      }
    },
  };
  return ctx;
}

export function withJob(ctx: Ctx, jobId: string): Ctx {
  return { ...ctx, jobId, metrics: { requests: 0, errors: 0 }, log: (l, m, d, s) => createCtxLog(ctx, jobId)(l, m, d, s) };
}

function createCtxLog(ctx: Ctx, jobId: string): Ctx['log'] {
  return async (level, message, data, sourceKey) => {
    if (level === 'error') console.error(`[veille] ${message}`, data ?? '');
    try {
      await ctx.db.insert(veilleJobLogs).values({ jobId, level, message: message.slice(0, 2000), data: data ?? null, sourceKey: sourceKey ?? null });
    } catch (err) {
      console.error('[veille] journal indisponible', err);
    }
  };
}

export const timeLeft = (ctx: Ctx) => ctx.deadline - Date.now();
