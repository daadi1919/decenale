import { NextResponse, after } from 'next/server';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { claims, partners } from '@/lib/db/schema';
import { parseWebhook, readCredentials } from '@/lib/espace-client/connectors/registry';
import { getPath } from '@/lib/espace-client/questionnaire/engine';
import { enqueueJob, runQueue } from '@/lib/espace-client/processing';
import { ecLog } from '@/lib/espace-client/server';
import { rateLimit } from '@/lib/security/rate-limit';
import { getClientIp, hashIp } from '@/lib/security/request';

/**
 * Notification entrante d'un partenaire. Le contenu n'est jamais appliqué tel quel : après
 * vérification (secret ou signature configurés par l'administrateur), une synchronisation du
 * sinistre concerné est programmée et relit l'information auprès de l'API du partenaire.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const eqSafe = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export async function POST(req: Request, ctx: RouteContext<'/api/partenaires/[slug]/webhook'>) {
  const { slug } = await ctx.params;
  if (!(await rateLimit(`ec-webhook:${hashIp(await getClientIp())}`, 300, 300))) return NextResponse.json({ error: 'Trop de requêtes.' }, { status: 429 });
  const [p] = await db.select().from(partners).where(eq(partners.slug, slug));
  const cfg = p ? parseWebhook(p) : null;
  if (!p || !p.active || !cfg?.enabled) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
  const secret = readCredentials(p.credentials).webhook?.secret;
  if (!secret) return NextResponse.json({ error: 'Webhook non configuré.' }, { status: 404 });
  const raw = await req.text();
  if (raw.length > 1_000_000) return NextResponse.json({ error: 'Contenu trop volumineux.' }, { status: 413 });
  const provided = req.headers.get(cfg.headerName) ?? '';
  let valid = false;
  if (cfg.verification === 'header_secret') valid = eqSafe(provided, secret);
  else {
    const digest = createHmac('sha256', secret).update(raw).digest('hex');
    valid = eqSafe(provided.toLowerCase(), `${cfg.signaturePrefix ?? ''}${digest}`.toLowerCase());
  }
  if (!valid) {
    await ecLog('warning', 'webhook', `Notification refusée (vérification invalide) pour ${p.name}`, { partnerId: p.id });
    return NextResponse.json({ error: 'Non autorisé.' }, { status: 401 });
  }
  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }
  const externalId = cfg.claimIdPath ? getPath(body, cfg.claimIdPath) : undefined;
  if (externalId === undefined || externalId === null || externalId === '') {
    await ecLog('warning', 'webhook', `Notification reçue de ${p.name} sans identifiant de sinistre exploitable`, { partnerId: p.id });
    return NextResponse.json({ ok: true, ignored: true });
  }
  const [c] = await db.select({ id: claims.id }).from(claims).where(and(eq(claims.partnerId, p.id), eq(claims.externalClaimId, String(externalId))));
  if (!c) {
    await ecLog('info', 'webhook', `Notification de ${p.name} pour un dossier inconnu (${String(externalId).slice(0, 80)})`, { partnerId: p.id });
    return NextResponse.json({ ok: true, ignored: true });
  }
  await enqueueJob('sync_claim', { claimId: c.id }, { dedupKey: `sync_claim:${c.id}`, claimId: c.id, partnerId: p.id });
  await ecLog('info', 'webhook', `Notification de ${p.name} : synchronisation programmée`, { partnerId: p.id, claimId: c.id });
  after(async () => {
    try {
      await runQueue(45_000, { mode: 'webhook' });
    } catch (err) {
      console.error('[espace-client] webhook', err);
    }
  });
  return NextResponse.json({ ok: true });
}
