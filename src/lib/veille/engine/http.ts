/**
 * Appels HTTP vers les sources : délai maximal, nouvelles tentatives sur erreur réseau
 * ou 5xx, gestion des quotas (429 + Retry-After, en-têtes x-rate-limit-*), comptage
 * des requêtes par source et par jour.
 */
import { eq, sql } from 'drizzle-orm';
import { veilleSources, veilleSourceUsage } from '@/lib/db/schema';
import type { Ctx } from './context';

export class RateLimitError extends Error {
  constructor(
    public sourceKey: string,
    public retryAt: Date,
  ) {
    super(`Quota atteint pour ${sourceKey} : reprise après ${retryAt.toISOString()}`);
  }
}

export class SourceHttpError extends Error {
  constructor(
    public sourceKey: string,
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function userAgent(ctx: Ctx) {
  const contact = ctx.settings.technical.userAgentContact;
  return `MDecennale-Veille/1.0${contact ? ` (${contact})` : ''}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Les en-têtes de quota retournés par la source sont conservés pour l'affichage. */
const QUOTA_HEADERS = ['x-rate-limit-limit', 'x-rate-limit-remaining', 'x-rate-limit-reset', 'retry-after', 'x-ratelimit-limit', 'x-ratelimit-remaining'];

export async function recordUsage(ctx: Ctx, sourceKey: string, delta: { requests?: number; errors?: number; results?: number; durationMs?: number }, quota?: Record<string, string>, error?: string) {
  const day = ctx.now().toISOString().slice(0, 10);
  const r = delta.requests ?? 0;
  const e = delta.errors ?? 0;
  const n = delta.results ?? 0;
  const d = Math.round(delta.durationMs ?? 0);
  if (ctx.metrics) {
    ctx.metrics.requests += r;
    ctx.metrics.errors += e;
  }
  try {
    await ctx.db
      .insert(veilleSourceUsage)
      .values({ sourceKey, day, requests: r, errors: e, results: n, durationMs: d })
      .onConflictDoUpdate({
        target: [veilleSourceUsage.sourceKey, veilleSourceUsage.day],
        set: {
          requests: sql`${veilleSourceUsage.requests} + ${r}`,
          errors: sql`${veilleSourceUsage.errors} + ${e}`,
          results: sql`${veilleSourceUsage.results} + ${n}`,
          durationMs: sql`${veilleSourceUsage.durationMs} + ${d}`,
        },
      });
    await ctx.db
      .update(veilleSources)
      .set({
        requestCount: sql`${veilleSources.requestCount} + ${r}`,
        errorCount: sql`${veilleSources.errorCount} + ${e}`,
        resultCount: sql`${veilleSources.resultCount} + ${n}`,
        ...(quota && Object.keys(quota).length ? { quota } : {}),
        ...(error ? { lastError: error.slice(0, 1000), lastErrorAt: ctx.now() } : {}),
      })
      .where(eq(veilleSources.key, sourceKey));
  } catch (err) {
    console.error('[veille] comptage indisponible', err);
  }
}

export interface FetchOptions {
  timeoutMs?: number;
  retries?: number;
  /** Statuts considérés comme « pas de résultat » (ex. 404 de l'API Sirene). */
  okStatuses?: number[];
}

/**
 * Espacement minimal entre deux appels d'une même source, d'après les limites publiées :
 * API Recherche d'entreprises 7 appels par seconde, API Sirene 30 requêtes par minute.
 * Les autres sources restent protégées par la gestion des réponses 429.
 */
const MIN_INTERVAL_MS: Record<string, number> = { 'recherche-entreprises': 1000 / 7 + 10, 'insee-sirene': 2000 + 50 };
const lastCall = new Map<string, number>();

async function throttle(sourceKey: string) {
  const gap = MIN_INTERVAL_MS[sourceKey];
  if (!gap) return;
  const wait = (lastCall.get(sourceKey) ?? 0) + gap - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall.set(sourceKey, Date.now());
}

export async function sourceFetch(ctx: Ctx, sourceKey: string, url: string, init: RequestInit = {}, opts: FetchOptions = {}): Promise<Response> {
  const retries = opts.retries ?? 2;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await throttle(sourceKey);
    const started = Date.now();
    try {
      const headers = new Headers(init.headers);
      if (!headers.has('user-agent')) headers.set('user-agent', userAgent(ctx));
      if (!headers.has('accept')) headers.set('accept', 'application/json');
      const res = await ctx.fetchImpl(url, { ...init, headers, signal: AbortSignal.timeout(opts.timeoutMs ?? 20000), cache: 'no-store' });
      const quota: Record<string, string> = {};
      for (const h of QUOTA_HEADERS) {
        const v = res.headers.get(h);
        if (v) quota[h] = v;
      }
      const ok = res.ok || (opts.okStatuses ?? []).includes(res.status);
      await recordUsage(ctx, sourceKey, { requests: 1, errors: ok ? 0 : 1, durationMs: Date.now() - started }, quota, ok ? undefined : `HTTP ${res.status} sur ${new URL(url).pathname}`);
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get('retry-after'));
        const reset = Number(res.headers.get('x-rate-limit-reset'));
        const at = Number.isFinite(retryAfter) && retryAfter > 0 ? Date.now() + retryAfter * 1000 : Number.isFinite(reset) && reset > Date.now() ? reset : Date.now() + 60000;
        throw new RateLimitError(sourceKey, new Date(at));
      }
      if (res.status >= 500 && attempt < retries) {
        lastErr = new SourceHttpError(sourceKey, res.status, `HTTP ${res.status}`);
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      // Quota presque épuisé (API Sirene : x-rate-limit-remaining) : on ralentit.
      const remaining = Number(res.headers.get('x-rate-limit-remaining'));
      const reset = Number(res.headers.get('x-rate-limit-reset'));
      if (res.headers.has('x-rate-limit-remaining') && remaining <= 0 && Number.isFinite(reset) && reset > Date.now()) {
        const wait = reset - Date.now();
        if (wait < 65000 && Date.now() + wait < ctx.deadline - 5000) await sleep(wait);
      }
      return res;
    } catch (err) {
      if (err instanceof RateLimitError) throw err;
      lastErr = err;
      await recordUsage(ctx, sourceKey, { requests: 1, errors: 1, durationMs: Date.now() - started }, undefined, `Erreur réseau : ${(err as Error).message}`);
      if (attempt < retries) await sleep(1000 * 2 ** attempt);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export async function sourceJson<T>(ctx: Ctx, sourceKey: string, url: string, init: RequestInit = {}, opts: FetchOptions = {}): Promise<{ status: number; data: T | null; headers: Headers }> {
  const res = await sourceFetch(ctx, sourceKey, url, init, opts);
  if (!res.ok) {
    if ((opts.okStatuses ?? []).includes(res.status)) return { status: res.status, data: null, headers: res.headers };
    const text = await res.text().catch(() => '');
    throw new SourceHttpError(sourceKey, res.status, `HTTP ${res.status} : ${text.slice(0, 300)}`);
  }
  return { status: res.status, data: (await res.json()) as T, headers: res.headers };
}
