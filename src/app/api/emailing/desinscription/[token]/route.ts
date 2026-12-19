import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyUnsubscribeToken } from '@/lib/emailing/crypto';
import { applyUnsubscribe } from '@/lib/emailing/engine/unsubscribe';

/**
 * Désinscription en un clic (RFC 8058) : les messageries envoient un POST
 * « List-Unsubscribe=One-Click » à l'adresse de l'en-tête List-Unsubscribe.
 * Un GET (clic manuel sur l'en-tête) renvoie vers la page de confirmation.
 */
export const dynamic = 'force-dynamic';

export async function POST(_req: Request, ctx: RouteContext<'/api/emailing/desinscription/[token]'>) {
  const { token } = await ctx.params;
  const id = verifyUnsubscribeToken(token);
  if (!id) return NextResponse.json({ error: 'Lien invalide.' }, { status: 400 });
  await applyUnsubscribe(db, id);
  return new NextResponse(null, { status: 200 });
}

export async function GET(req: Request, ctx: RouteContext<'/api/emailing/desinscription/[token]'>) {
  const { token } = await ctx.params;
  return NextResponse.redirect(new URL(`/desinscription/${encodeURIComponent(token)}`, req.url), 303);
}
