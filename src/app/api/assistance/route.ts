import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isSameOrigin, readJson } from '@/lib/security/same-origin';
import { rateLimit } from '@/lib/security/rate-limit';
import { getClientIp, hashIp } from '@/lib/security/request';
import { latestOpenConversation, listConversations, ownConversation, resolveActor } from '@/lib/assistance/access';
import { startConversation } from '@/lib/assistance/engine';
import { conversationView, jsonError } from '@/lib/assistance/view';

/**
 * Ouverture ou reprise d'une conversation (POST) et liste des conversations du client (GET).
 * Canal « public » : visiteur identifié par un cookie aléatoire ; canal « client » : session de l'espace client.
 */
export const dynamic = 'force-dynamic';

const channel = z.enum(['public', 'client']);
const body = z.object({ channel, conversationId: z.uuid().optional(), fresh: z.boolean().optional() });

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return jsonError('Origine refusée.', 403);
  let input;
  try {
    input = body.parse(await readJson(req, 2_000));
  } catch {
    return jsonError('Requête invalide.');
  }
  const actor = await resolveActor(input.channel, { create: true });
  if (!actor) return jsonError(input.channel === 'client' ? 'Session expirée : reconnectez-vous.' : 'Assistance indisponible.', input.channel === 'client' ? 401 : 404);
  const ipHash = hashIp(await getClientIp());

  let conv = input.conversationId ? await ownConversation(actor, input.conversationId) : null;
  if (!conv && !input.fresh) conv = await latestOpenConversation(actor);
  if (!conv) {
    if (!(await rateLimit(`chat-start:${actor.clientId ?? ipHash}`, 20, 3600))) return jsonError('Trop de conversations ouvertes. Réessayez plus tard.', 429);
    conv = await startConversation({ channel: actor.channel, clientId: actor.clientId }, { visitorTokenHash: actor.visitorHash, ipHash });
  }
  return NextResponse.json({ ok: true, conversation: await conversationView(conv) });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const parsed = channel.safeParse(url.searchParams.get('channel'));
  if (!parsed.success) return jsonError('Requête invalide.');
  const actor = await resolveActor(parsed.data);
  if (!actor) return NextResponse.json({ ok: true, conversations: [] });
  return NextResponse.json({ ok: true, conversations: await listConversations(actor) });
}
