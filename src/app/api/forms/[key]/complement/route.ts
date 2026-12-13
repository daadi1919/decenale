import { NextResponse } from 'next/server';
import { z } from 'zod';
import { completeLead, LeadValidationError } from '@/lib/leads/service';
import { rateLimit } from '@/lib/security/rate-limit';
import { getClientIp, hashIp } from '@/lib/security/request';
import { isSameOrigin, readJson } from '@/lib/security/same-origin';

const bodySchema = z.object({
  token: z.string().min(20).max(100),
  values: z.record(z.string().max(60), z.unknown()),
});

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: 'Origine refusée.' }, { status: 403 });
  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await readJson(req));
  } catch {
    return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
  }
  const ipHash = hashIp(await getClientIp());
  if (!(await rateLimit(`complement:${ipHash}`, 20, 600))) {
    return NextResponse.json({ error: 'Trop de tentatives.' }, { status: 429 });
  }
  try {
    const res = await completeLead(body.token, body.values);
    if (!res) return NextResponse.json({ error: 'Ce lien de complément a expiré. Votre demande est bien enregistrée.' }, { status: 410 });
    return NextResponse.json({ ok: true, reference: res.reference });
  } catch (err) {
    if (err instanceof LeadValidationError) {
      return NextResponse.json({ error: 'Certains champs sont à corriger.', fieldErrors: err.fieldErrors }, { status: 422 });
    }
    console.error('[forms] complément impossible', err);
    return NextResponse.json({ error: 'Enregistrement impossible pour le moment.' }, { status: 500 });
  }
}
