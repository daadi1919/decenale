import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { createLead, getActiveForm, LeadValidationError } from '@/lib/leads/service';
import { rateLimit } from '@/lib/security/rate-limit';
import { getClientIp, hashIp } from '@/lib/security/request';
import { isSameOrigin, readJson } from '@/lib/security/same-origin';
import { notifyNewLead } from '@/lib/leads/notify';

const bodySchema = z.object({
  values: z.record(z.string().max(60), z.unknown()),
  meta: z
    .object({
      startedAt: z.number().int().optional(),
      website: z.string().max(200).optional(), // pot de miel
      page: z.string().max(300).optional(),
      utm: z.record(z.string().max(40), z.string().max(200)).optional(),
    })
    .default({}),
});

const MIN_FILL_MS = 2500;

export async function POST(req: Request, ctx: RouteContext<'/api/forms/[key]'>) {
  const { key } = await ctx.params;
  if (!isSameOrigin(req)) return NextResponse.json({ error: 'Origine refusée.' }, { status: 403 });

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await readJson(req));
  } catch {
    return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
  }

  const form = await getActiveForm(key);
  if (!form) return NextResponse.json({ error: 'Formulaire introuvable.' }, { status: 404 });

  // Robots : réponse neutre, rien n'est enregistré.
  const tooFast = body.meta.startedAt !== undefined && Date.now() - body.meta.startedAt < MIN_FILL_MS;
  if (body.meta.website || tooFast) {
    return NextResponse.json({ ok: true, reference: null, complementToken: null });
  }

  const ipHash = hashIp(await getClientIp());
  const allowed =
    (await rateLimit(`form:${ipHash}:10m`, 5, 600)) && (await rateLimit(`form:${ipHash}:1d`, 20, 86400));
  if (!allowed) {
    return NextResponse.json(
      { error: 'Trop de demandes envoyées. Réessayez plus tard ou appelez-nous.' },
      { status: 429 },
    );
  }

  try {
    const source: Record<string, string> = {};
    if (body.meta.page) source.page = body.meta.page;
    for (const [k, v] of Object.entries(body.meta.utm ?? {})) if (/^utm_[a-z]+$/.test(k)) source[k] = v;
    const { lead, complementToken } = await createLead({ form, values: body.values, source, ipHash });
    after(() => notifyNewLead(lead));
    return NextResponse.json({ ok: true, reference: lead.reference, complementToken });
  } catch (err) {
    if (err instanceof LeadValidationError) {
      return NextResponse.json({ error: 'Certains champs sont à corriger.', fieldErrors: err.fieldErrors }, { status: 422 });
    }
    console.error('[forms] création impossible', err);
    return NextResponse.json({ error: 'Envoi impossible pour le moment. Réessayez dans un instant.' }, { status: 500 });
  }
}
