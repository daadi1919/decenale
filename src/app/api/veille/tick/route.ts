import { NextResponse } from 'next/server';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { db } from '@/lib/db';
import { createCtx } from '@/lib/veille/engine/context';
import { heartbeatWorker } from '@/lib/veille/engine/jobs';
import { runTick } from '@/lib/veille/engine/tick';
import { getVeilleSettings } from '@/lib/veille/server';

/**
 * Tranche de traitement de la veille : planification des campagnes et enrichissements dus,
 * puis exécution de la file dans la limite de durée. Appelée par le déclencheur planifié
 * (Vercel Schedules ou tout planificateur externe) avec « Authorization: Bearer CRON_SECRET ».
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get('authorization') ?? '';
  if (!secret) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: 'Non autorisé.' }, { status: 401 });
  const settings = await getVeilleSettings();
  const workerId = `vercel:${process.env.VERCEL_ENV ?? 'local'}`;
  const budgetMs = Math.min(settings.technical.sliceSeconds, maxDuration - 20) * 1000;
  // Verrou propre à cette invocation : une invocation dépassée ne peut plus écrire sur une tâche reprise ailleurs.
  const ctx = createCtx({ db, settings, workerId: `${workerId}:${randomUUID().slice(0, 8)}`, budgetMs });
  try {
    const report = await runTick(ctx);
    await heartbeatWorker(db, workerId, 'planifié', { processed: report.processed.length, error: null });
    return NextResponse.json({ ok: true, ...report });
  } catch (err) {
    await heartbeatWorker(db, workerId, 'planifié', { error: (err as Error).message }).catch(() => {});
    console.error('[veille] tick', err);
    return NextResponse.json({ ok: false, error: 'Erreur de traitement.' }, { status: 500 });
  }
}
