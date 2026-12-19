import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getMailSettings, loadProvider } from '@/lib/emailing/server';
import { processWebhookEvent } from '@/lib/emailing/engine/webhooks';

/**
 * Webhooks Resend : signature Svix vérifiée sur le corps brut, événements dédupliqués par
 * identifiant (svix-id). Toute requête non signée correctement est refusée.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 256_000) return NextResponse.json({ error: 'Corps trop volumineux.' }, { status: 413 });
  const handle = await loadProvider('resend');
  if (!handle) return NextResponse.json({ error: 'Fournisseur non configuré.' }, { status: 503 });
  if (!handle.provider.verifyWebhook(raw, req.headers)) return NextResponse.json({ error: 'Signature invalide.' }, { status: 401 });
  const ev = handle.provider.parseWebhook(raw, req.headers);
  if (!ev) return NextResponse.json({ ok: true, ignored: true });
  const s = await getMailSettings();
  try {
    const result = await processWebhookEvent(db, 'resend', ev, { trackEngagement: s.sending.trackOpens || s.sending.trackClicks });
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    console.error('[emailing] webhook', (err as Error).message);
    // 500 : le fournisseur renverra l'événement (traitement idempotent).
    return NextResponse.json({ error: 'Erreur de traitement.' }, { status: 500 });
  }
}
