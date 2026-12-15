import 'server-only';
/**
 * Accès aux conversations côté client : un client de l'espace client ne voit que les siennes ;
 * un visiteur n'accède qu'à celles liées au jeton aléatoire de son cookie (seule l'empreinte
 * SHA-256 du jeton est stockée). Aucune conversation n'est accessible par sa seule référence.
 */
import { createHash, randomBytes } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { getClientIp, hashIp } from '@/lib/security/request';
import { and, desc, eq, notInArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatConversations, type ChatConversation } from '@/lib/db/schema';
import { getCurrentClient } from '@/lib/espace-client/client-auth';
import { HUMAN_STATES, type Channel, type ConversationState } from './config';
import { getChatSettings } from './server';

export const VISITOR_COOKIE = 'md_chat';
const VISITOR_DAYS = 30;
const PUBLIC_RESUME_MS = 48 * 3600 * 1000;

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

export interface ChatActor {
  channel: Channel;
  clientId: string | null;
  visitorHash: string | null;
}

/** Identifie l'auteur de la requête ; null si le canal est désactivé ou la session absente. */
export async function resolveActor(channel: Channel, opts: { create?: boolean } = {}): Promise<ChatActor | null> {
  const settings = await getChatSettings();
  if (!settings.channels[channel]) return null;
  if (channel === 'client') {
    const me = await getCurrentClient();
    return me ? { channel, clientId: me.id, visitorHash: null } : null;
  }
  const jar = await cookies();
  let token = jar.get(VISITOR_COOKIE)?.value ?? null;
  if (token && !/^[A-Za-z0-9_-]{43}$/.test(token)) token = null;
  if (!token) {
    if (!opts.create) return null;
    token = randomBytes(32).toString('base64url');
    jar.set(VISITOR_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: VISITOR_DAYS * 86400 });
  }
  return { channel, clientId: null, visitorHash: hashToken(token) };
}

const ownership = (a: ChatActor) => (a.clientId ? eq(chatConversations.clientId, a.clientId) : eq(chatConversations.visitorTokenHash, a.visitorHash!));

export async function ownConversation(actor: ChatActor, id: string): Promise<ChatConversation | null> {
  const [c] = await db
    .select()
    .from(chatConversations)
    .where(and(eq(chatConversations.id, id), eq(chatConversations.channel, actor.channel), ownership(actor)));
  return c ?? null;
}

/** Conversation en cours la plus récente (le client la retrouve après rechargement). */
export async function latestOpenConversation(actor: ChatActor): Promise<ChatConversation | null> {
  const [c] = await db
    .select()
    .from(chatConversations)
    .where(and(eq(chatConversations.channel, actor.channel), ownership(actor), notInArray(chatConversations.state, ['closed', 'archived'])))
    .orderBy(desc(chatConversations.lastMessageAt))
    .limit(1);
  if (!c) return null;
  // Visiteur anonyme (appareil éventuellement partagé) : reprise automatique limitée à 48 h,
  // sauf si un conseiller traite la conversation (la réponse doit rester retrouvable).
  if (!actor.clientId && !HUMAN_STATES.includes(c.state as ConversationState) && Date.now() - c.lastMessageAt.getTime() > PUBLIC_RESUME_MS) return null;
  return c;
}

export async function listConversations(actor: ChatActor, limit = 30) {
  return db
    .select({ id: chatConversations.id, reference: chatConversations.reference, state: chatConversations.state, subject: chatConversations.subject, lastMessageAt: chatConversations.lastMessageAt })
    .from(chatConversations)
    .where(and(eq(chatConversations.channel, actor.channel), ownership(actor), notInArray(chatConversations.state, ['archived'])))
    .orderBy(desc(chatConversations.lastMessageAt))
    .limit(limit);
}

export interface RequestTrace {
  ip: string;
  ua: string;
  browser: string;
  tab: string | null;
  automation: boolean;
  via: 'widget' | 'api';
}

const browserFamily = (ua: string) =>
  /HeadlessChrome/i.test(ua) ? 'Chrome sans interface' : /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /curl|wget|python|node|axios|go-http/i.test(ua) ? 'Outil en ligne de commande' : ua ? 'Autre' : 'Inconnu';

/**
 * Trace technique d'une requête d'écriture, pour expliquer un message inattendu : empreintes courtes
 * (adresse et navigateur, non réversibles), famille de navigateur, onglet et indicateur d'automate.
 * Jamais renvoyée au navigateur du client.
 */
export async function requestTrace(): Promise<RequestTrace> {
  const h = await headers();
  const ua = (h.get('user-agent') ?? '').slice(0, 400);
  const tab = h.get('x-chat-tab');
  return {
    ip: hashIp(await getClientIp()).slice(0, 10),
    ua: ua ? hashToken(ua).slice(0, 10) : '',
    browser: browserFamily(ua),
    tab: tab && /^[a-z0-9]{4,16}$/.test(tab) ? tab : null,
    automation: h.get('x-chat-automation') === '1' || /HeadlessChrome/i.test(ua),
    via: tab ? 'widget' : 'api',
  };
}
