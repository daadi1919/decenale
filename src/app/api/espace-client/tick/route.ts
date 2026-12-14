import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { tick } from '@/lib/espace-client/processing';
import { getEcSettings } from '@/lib/espace-client/server';

/**
 * Tranche de traitement de l'espace client : planification des synchronisations dont la
 * fréquence a été saisie par l'administrateur, puis exécution de la file technique
 * (transmissions, reprises après erreur). Appelée avec « Authorization: Bearer CRON_SECRET ».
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
  const { technical } = await getEcSettings();
  try {
    const report = await tick(Math.min(technical.sliceSeconds, maxDuration - 20) * 1000, 'planifié');
    return NextResponse.json({ ok: true, ...report });
  } catch (err) {
    console.error('[espace-client] tick', err);
    return NextResponse.json({ ok: false, error: 'Erreur de traitement.' }, { status: 500 });
  }
}
