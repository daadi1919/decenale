import { NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth/session';
import { assertVeille } from '@/lib/veille/server';
import { getCampaignTracking } from '@/lib/veille/tracking';

/**
 * Suivi technique d'une campagne en JSON, pour l'actualisation automatique de la fiche
 * campagne (sans rechargement). Même droit que la page : veille:campaigns.
 */
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: RouteContext<'/api/veille/campagnes/[id]/suivi'>) {
  try {
    await assertVeille('veille:campaigns');
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });
    throw err;
  }
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Identifiant invalide.' }, { status: 400 });
  const data = await getCampaignTracking(id);
  return NextResponse.json(data, { headers: { 'cache-control': 'no-store' } });
}
