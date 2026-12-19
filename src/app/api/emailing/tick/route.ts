import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { engineDeps } from '@/lib/emailing/server';
import { runEmailingTick } from '@/lib/emailing/engine/tick';

/**
 * Tranche du moteur d'envoi. Appelée par Vercel Schedules (ou tout planificateur externe) avec
 * « Authorization: Bearer CRON_SECRET ». Sans activation du module, rien n'est envoyé.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const a = Buffer.from(req.headers.get('authorization') ?? '');
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: 'Non autorisé.' }, { status: 401 });
  try {
    const deps = await engineDeps((maxDuration - 30) * 1000, `vercel:${process.env.VERCEL_ENV ?? 'local'}`);
    const report = await runEmailingTick(deps);
    return NextResponse.json({ ok: true, ...report });
  } catch (err) {
    console.error('[emailing] tick', (err as Error).message);
    return NextResponse.json({ ok: false, error: 'Erreur de traitement.' }, { status: 500 });
  }
}
