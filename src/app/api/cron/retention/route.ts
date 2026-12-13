import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { applyRetention } from '@/lib/leads/retention';

export const dynamic = 'force-dynamic';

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
  const result = await applyRetention();
  return NextResponse.json({ ok: true, ...result });
}
