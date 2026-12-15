import 'server-only';
/**
 * Socle serveur de l'assistance : réglages, droits (toujours vérifiés côté serveur), journal
 * d'activité et références. Même organisation que l'espace client (src/lib/espace-client/server.ts).
 */
import { cache } from 'react';
import { randomBytes } from 'node:crypto';
import { redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatEvents, settings } from '@/lib/db/schema';
import { AuthError, getCurrentUser, type SessionUser } from '@/lib/auth/session';
import { canChat, CHAT_SETTINGS_KEY, parseChatSettings, type ChatPermission, type ChatSettings } from './config';

export const getChatSettings = cache(async (): Promise<ChatSettings> => {
  const [row] = await db.select().from(settings).where(eq(settings.key, CHAT_SETTINGS_KEY));
  return parseChatSettings(row?.value);
});

export async function saveChatSettings(value: ChatSettings) {
  const v = value as unknown as Record<string, unknown>;
  await db.insert(settings).values({ key: CHAT_SETTINGS_KEY, value: v }).onConflictDoUpdate({ target: settings.key, set: { value: v, updatedAt: new Date() } });
}

export async function hasChat(user: SessionUser, permission: ChatPermission) {
  return canChat(user.role, permission, (await getChatSettings()).rolePermissions);
}

export async function requireChat(permission: ChatPermission): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/admin/login');
  if (!(await hasChat(user, permission))) redirect('/admin?refus=1');
  return user;
}

export async function assertChat(permission: ChatPermission): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new AuthError('Session expirée : reconnectez-vous.');
  if (!(await hasChat(user, permission))) throw new AuthError('Action non autorisée pour votre rôle.');
  return user;
}

/** Journal d'activité ; ne contient jamais de mot de passe ni de contenu de pièce jointe. */
export async function chatEvent(type: string, extra: { conversationId?: string | null; userId?: string | null; from?: string | null; to?: string | null; data?: Record<string, unknown> } = {}) {
  try {
    await db.insert(chatEvents).values({ type, conversationId: extra.conversationId ?? null, userId: extra.userId ?? null, fromState: extra.from ?? null, toState: extra.to ?? null, data: extra.data });
  } catch (err) {
    console.error('[assistance] journal', err);
  }
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeConversationReference(now = new Date()): string {
  const bytes = randomBytes(6);
  let s = '';
  for (const b of bytes) s += ALPHABET[b % ALPHABET.length];
  return `CV-${now.getFullYear()}-${s}`;
}

export const todayIso = () => new Date().toISOString().slice(0, 10);
