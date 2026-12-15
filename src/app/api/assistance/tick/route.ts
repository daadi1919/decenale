import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { assistanceTick } from '@/lib/assistance/maintenance';

/** Traitements périodiques de l'assistance. Appelée avec « Authorization: Bearer CRON_SECRET ». */
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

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
  try {
    return NextResponse.json({ ok: true, ...(await assistanceTick()) });
  } catch (err) {
    console.error('[assistance] tick', err);
    return NextResponse.json({ ok: false, error: 'Erreur de traitement.' }, { status: 500 });
  }
}
