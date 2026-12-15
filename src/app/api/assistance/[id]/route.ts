import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { chatConversations } from '@/lib/db/schema';
import { isSameOrigin, readJson } from '@/lib/security/same-origin';
import { rateLimit } from '@/lib/security/rate-limit';
import { getClientIp, hashIp } from '@/lib/security/request';
import { ownConversation, requestTrace, resolveActor } from '@/lib/assistance/access';
import { handleAction, handleUserMessage, markReadByClient } from '@/lib/assistance/engine';
import { chatEvent } from '@/lib/assistance/server';
import { conversationView, jsonError } from '@/lib/assistance/view';

export const dynamic = 'force-dynamic';

const channel = z.enum(['public', 'client']);
const action = z.discriminatedUnion('type', [
  z.object({ type: z.literal('choose'), value: z.string().trim().min(1).max(120) }),
  z.object({ type: z.literal('human') }),
  z.object({ type: z.literal('feedback'), messageId: z.uuid(), helpful: z.boolean() }),
  z.object({ type: z.literal('satisfaction'), score: z.number().int().min(1).max(5), comment: z.string().max(1000).optional() }),
  z.object({ type: z.literal('cancel_scenario') }),
  z.object({ type: z.literal('resolved') }),
]);
const body = z.discriminatedUnion('type', [
  z.object({ channel, type: z.literal('message'), text: z.string().trim().min(1).max(2000) }),
  z.object({ channel, type: z.literal('action'), action }),
  z.object({
    channel,
    type: z.literal('contact'),
    name: z.string().trim().max(120).default(''),
    email: z.union([z.email().max(200), z.literal('')]).default(''),
    phone: z.string().trim().max(40).regex(/^[+0-9 ().-]*$/, 'Téléphone invalide').default(''),
    consent: z.literal(true),
  }),
]);

async function load(req: Request, id: string, ch: 'public' | 'client') {
  if (!z.uuid().safeParse(id).success) return null;
  const actor = await resolveActor(ch);
  if (!actor) return null;
  return ownConversation(actor, id);
}

export async function GET(req: Request, ctx: RouteContext<'/api/assistance/[id]'>) {
  const { id } = await ctx.params;
  const url = new URL(req.url);
  const ch = channel.safeParse(url.searchParams.get('channel'));
  if (!ch.success) return jsonError('Requête invalide.');
  const conv = await load(req, id, ch.data);
  if (!conv) return jsonError('Conversation introuvable.', 404);
  const after = url.searchParams.get('after');
  await markReadByClient(conv.id);
  return NextResponse.json({ ok: true, conversation: await conversationView(conv, after && !Number.isNaN(Date.parse(after)) ? after : null) });
}

export async function POST(req: Request, ctx: RouteContext<'/api/assistance/[id]'>) {
  if (!isSameOrigin(req)) return jsonError('Origine refusée.', 403);
  const { id } = await ctx.params;
  let input;
  try {
    input = body.parse(await readJson(req, 8_000));
  } catch {
    return jsonError('Requête invalide.');
  }
  const conv = await load(req, id, input.channel);
  if (!conv) return jsonError('Conversation introuvable.', 404);
  if (!(await rateLimit(`chat-msg:${conv.id}`, 40, 300))) return jsonError('Trop de messages en peu de temps. Patientez un instant.', 429);
  // Limite globale par adresse (empreinte) : empêche de contourner la limite en multipliant les conversations.
  const ipHash = hashIp(await getClientIp());
  if (!(await rateLimit(`chat-msg-ip:${conv.clientId ?? ipHash}`, 120, 300))) return jsonError('Trop de messages en peu de temps. Patientez un instant.', 429);

  if (conv.state === 'closed' || conv.state === 'archived') return jsonError('Cette conversation est clôturée. Ouvrez une nouvelle conversation pour toute nouvelle demande.', 409);
  const trace = await requestTrace();
  await chatEvent('client_request', { conversationId: conv.id, data: { type: input.type === 'action' ? `action:${input.action.type}` : input.type, ...trace } });
  if (input.type === 'message') await handleUserMessage(conv, input.text, { trace: { ...trace } });
  else if (input.type === 'action') {
    const r = await handleAction(conv, input.action);
    if (!r.ok && r.message) return jsonError(r.message);
  } else {
    if (conv.clientId) return jsonError('Vos coordonnées sont déjà connues du cabinet.');
    if (!input.email && !input.phone) return jsonError('Indiquez un e-mail ou un téléphone.');
    await db
      .update(chatConversations)
      .set({ visitorName: input.name || null, visitorEmail: input.email || null, visitorPhone: input.phone || null, contactConsentAt: new Date() })
      .where(eq(chatConversations.id, conv.id));
    await chatEvent('visitor_contact', { conversationId: conv.id });
  }
  const fresh = (await ownConversation((await resolveActor(input.channel))!, conv.id))!;
  return NextResponse.json({ ok: true, conversation: await conversationView(fresh) });
}
