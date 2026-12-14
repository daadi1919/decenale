/**
 * Enrichissement progressif : tentatives successives selon le plan configuré (délais,
 * nombre maximal, sources, informations recherchées, plage horaire), arrêt dès que les
 * informations attendues sont trouvées. Chaque coordonnée conserve sa source et sa date.
 */
import { and, asc, eq, lte, ne, notInArray } from 'drizzle-orm';
import { veilleCompanies, veilleContacts, veilleEnrichmentAttempts, veilleEnrichmentStates, type VeilleJob } from '@/lib/db/schema';
import { scanWebsite } from '../connectors/website';
import { nextWindowStart, withinWindow } from '../schedule';
import type { EnrichmentPlan } from '../types';
import { RateLimitError } from './http';
import type { Ctx } from './context';
import { timeLeft } from './context';
import { checkpoint, type JobOutcome } from './jobs';
import { loadSource } from './sources';
import { storeRecord } from './store';
import { rescore } from './campaign';

/** L'enrichissement est-il terminé au vu des informations trouvées ? (pur, testé) */
export function enrichmentDone(plan: Pick<EnrichmentPlan, 'targets' | 'stopWhen'>, found: Set<string>) {
  if (!plan.targets.length) return true;
  return plan.stopWhen === 'any_found' ? plan.targets.some((t) => found.has(t)) : plan.targets.every((t) => found.has(t));
}

/** Délai avant la tentative suivante (la dernière valeur est réutilisée). */
export function nextDelayHours(plan: Pick<EnrichmentPlan, 'delaysHours'>, attemptsDone: number) {
  const d = plan.delaysHours;
  if (!d.length) return 0;
  return d[Math.min(attemptsDone, d.length - 1)]!;
}

export async function enrichCompany(ctx: Ctx, companyId: string, jobId: string | null): Promise<string> {
  const { db } = ctx;
  const [state] = await db.select().from(veilleEnrichmentStates).where(eq(veilleEnrichmentStates.companyId, companyId));
  const [company] = await db.select().from(veilleCompanies).where(eq(veilleCompanies.id, companyId));
  if (!state || !company) return 'absent';
  const plan = state.plan;
  const now = ctx.now();
  if (!withinWindow(now, plan.windowStart, plan.windowEnd)) {
    await db.update(veilleEnrichmentStates).set({ nextAttemptAt: nextWindowStart(now, plan.windowStart, plan.windowEnd), updatedAt: now }).where(eq(veilleEnrichmentStates.companyId, companyId));
    return 'hors plage horaire';
  }
  const attempt = state.attempts + 1;
  await db.update(veilleEnrichmentStates).set({ status: 'running', lastAttemptAt: now, updatedAt: now }).where(eq(veilleEnrichmentStates.companyId, companyId));
  await db.update(veilleCompanies).set({ enrichmentStatus: 'running' }).where(eq(veilleCompanies.id, companyId));

  for (const sourceKey of plan.sources) {
    const startedAt = ctx.now();
    try {
      if (sourceKey === 'website') {
        const sites = await db
          .select()
          .from(veilleContacts)
          .where(and(eq(veilleContacts.companyId, companyId), eq(veilleContacts.kind, 'website'), ne(veilleContacts.verificationStatus, 'invalid')))
          .orderBy(asc(veilleContacts.createdAt))
          .limit(2);
        if (!sites.length) {
          await db.insert(veilleEnrichmentAttempts).values({ companyId, jobId, attemptNumber: attempt, sourceKey, status: 'no_input', error: 'Aucun site officiel connu', startedAt, finishedAt: ctx.now() });
          continue;
        }
        const found: Record<string, number> = {};
        for (const site of sites) {
          const scan = await scanWebsite(ctx, site.normalizedValue, company.siren, { maxPages: ctx.settings.technical.websiteMaxPages, declared: site.sourceKey === 'inpi-rne' || site.manual });
          if (scan.pages.length) {
            await db
              .update(veilleContacts)
              .set({ lastVerifiedAt: ctx.now(), ...(scan.sirenFound ? { verificationStatus: 'verified', confidence: 90 } : {}), updatedAt: ctx.now() })
              .where(eq(veilleContacts.id, site.id));
          }
          for (const c of scan.contacts) {
            if (c.kind === 'website') continue;
            found[c.kind] = (found[c.kind] ?? 0) + 1;
            await db
              .insert(veilleContacts)
              .values({
                companyId,
                kind: c.kind,
                value: c.value,
                normalizedValue: c.normalized,
                scope: 'company',
                sourceKey: 'website',
                sourceUrl: c.sourceUrl,
                confidence: c.confidence,
                verificationStatus: scan.sirenFound ? 'verified' : 'unverified',
                lastVerifiedAt: ctx.now(),
              })
              .onConflictDoUpdate({
                target: [veilleContacts.companyId, veilleContacts.kind, veilleContacts.normalizedValue],
                set: { lastVerifiedAt: ctx.now(), updatedAt: ctx.now() },
              });
          }
          await db.insert(veilleEnrichmentAttempts).values({
            companyId,
            jobId,
            attemptNumber: attempt,
            sourceKey,
            status: scan.pages.length ? 'done' : 'unreachable',
            found: { site: site.normalizedValue, pages: scan.pages.length, sirenFound: scan.sirenFound, robots: scan.blockedByRobots, ...found },
            error: scan.error ?? null,
            startedAt,
            finishedAt: ctx.now(),
          });
        }
      } else {
        const src = await loadSource(ctx, sourceKey);
        if (!src?.enabled || !src.connector.lookup) {
          await db.insert(veilleEnrichmentAttempts).values({ companyId, jobId, attemptNumber: attempt, sourceKey, status: 'skipped', error: 'Source désactivée ou sans consultation', startedAt, finishedAt: ctx.now() });
          continue;
        }
        const rec = await src.connector.lookup(ctx, src, company.siren);
        if (rec) await storeRecord(ctx, rec, { sourceKey });
        await db.insert(veilleEnrichmentAttempts).values({
          companyId,
          jobId,
          attemptNumber: attempt,
          sourceKey,
          status: rec ? 'done' : 'not_found',
          found: rec ? { domains: rec.domains?.length ?? 0, people: rec.people?.length ?? 0 } : null,
          startedAt,
          finishedAt: ctx.now(),
        });
      }
    } catch (err) {
      await db.insert(veilleEnrichmentAttempts).values({ companyId, jobId, attemptNumber: attempt, sourceKey, status: 'error', error: (err as Error).message.slice(0, 1000), startedAt, finishedAt: ctx.now() });
      if (err instanceof RateLimitError) {
        await db.update(veilleEnrichmentStates).set({ status: 'scheduled', nextAttemptAt: err.retryAt, updatedAt: ctx.now() }).where(eq(veilleEnrichmentStates.companyId, companyId));
        throw err;
      }
    }
  }

  const kinds = await db
    .selectDistinct({ kind: veilleContacts.kind })
    .from(veilleContacts)
    .where(and(eq(veilleContacts.companyId, companyId), ne(veilleContacts.verificationStatus, 'invalid')));
  const done = enrichmentDone(plan, new Set(kinds.map((k) => k.kind)));
  const status = done ? 'completed' : attempt >= plan.maxAttempts ? 'exhausted' : 'scheduled';
  await db
    .update(veilleEnrichmentStates)
    .set({
      status,
      attempts: attempt,
      nextAttemptAt: status === 'scheduled' ? new Date(ctx.now().getTime() + nextDelayHours(plan, attempt) * 3600 * 1000) : null,
      updatedAt: ctx.now(),
    })
    .where(eq(veilleEnrichmentStates.companyId, companyId));
  const [fresh] = await db.update(veilleCompanies).set({ enrichmentStatus: status, updatedAt: ctx.now() }).where(eq(veilleCompanies.id, companyId)).returning();
  if (fresh) await rescore(ctx, fresh);
  return status;
}

/** Tâche d'enrichissement : entreprises désignées, ou toutes celles dont la tentative est due. */
export async function runEnrich(ctx: Ctx, job: VeilleJob): Promise<JobOutcome> {
  const lease = Math.max(60, ctx.settings.technical.sliceSeconds + 60);
  const progress = { ...job.progress } as { done?: string[]; results?: Record<string, number> };
  progress.done ??= [];
  progress.results ??= {};
  const ids = Array.isArray(job.payload.companyIds) ? (job.payload.companyIds as string[]) : null;
  for (;;) {
    if (timeLeft(ctx) < 30000) return { done: false, progress };
    if ((await checkpoint(ctx, job.id, progress, lease)) === 'stop') return { done: false, progress, stopped: true };
    let next: string | undefined;
    if (ids) next = ids.find((id) => !progress.done!.includes(id));
    else {
      const [due] = await ctx.db
        .select({ id: veilleEnrichmentStates.companyId })
        .from(veilleEnrichmentStates)
        .where(and(eq(veilleEnrichmentStates.status, 'scheduled'), lte(veilleEnrichmentStates.nextAttemptAt, ctx.now()), progress.done.length ? notInArray(veilleEnrichmentStates.companyId, progress.done) : undefined))
        .orderBy(asc(veilleEnrichmentStates.nextAttemptAt))
        .limit(1);
      next = due?.id;
    }
    if (!next) return { done: true, progress, result: progress.results };
    const status = await enrichCompany(ctx, next, job.id);
    progress.done.push(next);
    progress.results[status] = (progress.results[status] ?? 0) + 1;
  }
}
