import 'server-only';
/**
 * Sessions et jetons des comptes clients. Même principe que les sessions du back-office
 * (jeton aléatoire dans un cookie httpOnly, empreinte SHA-256 en base) mais table et cookie
 * distincts : une session client ne donne jamais accès au back-office, et inversement.
 */
import { createHash, randomBytes } from 'node:crypto';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { and, eq, gt, isNull, lt, ne } from 'drizzle-orm';
import { db } from '@/lib/db';
import { clientAccounts, clientSessions, clientTokens } from '@/lib/db/schema';

export const CLIENT_COOKIE = 'md_client';
const SESSION_DAYS = 7;
export const TOKEN_TTL_HOURS = { activation: 72, email_verification: 48, password_reset: 1 } as const;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

export interface ClientUser {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
}

export class ClientAuthError extends Error {}

export async function createClientSession(clientId: string) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400 * 1000);
  const ua = (await headers()).get('user-agent')?.slice(0, 300) ?? null;
  await db.insert(clientSessions).values({ id: sha256(token), clientId, expiresAt, userAgent: ua });
  await db.delete(clientSessions).where(lt(clientSessions.expiresAt, new Date()));
  (await cookies()).set(CLIENT_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', expires: expiresAt });
}

export async function currentSessionId(): Promise<string | null> {
  const token = (await cookies()).get(CLIENT_COOKIE)?.value;
  return token && token.length <= 100 ? sha256(token) : null;
}

export async function destroyClientSession() {
  const jar = await cookies();
  const token = jar.get(CLIENT_COOKIE)?.value;
  if (token) await db.delete(clientSessions).where(eq(clientSessions.id, sha256(token)));
  jar.delete(CLIENT_COOKIE);
}

/** Ferme toutes les sessions d'un client (sauf, éventuellement, la session courante). */
export async function destroyOtherClientSessions(clientId: string, keepId?: string | null) {
  await db.delete(clientSessions).where(keepId ? and(eq(clientSessions.clientId, clientId), ne(clientSessions.id, keepId)) : eq(clientSessions.clientId, clientId));
}

/** Session client brute (y compris un compte qui doit encore changer son mot de passe temporaire). */
const getSessionClient = cache(async () => {
  const id = await currentSessionId();
  if (!id) return null;
  const [row] = await db
    .select({
      id: clientAccounts.id,
      email: clientAccounts.email,
      firstName: clientAccounts.firstName,
      lastName: clientAccounts.lastName,
      status: clientAccounts.status,
      mustChangePassword: clientAccounts.mustChangePassword,
    })
    .from(clientSessions)
    .innerJoin(clientAccounts, eq(clientAccounts.id, clientSessions.clientId))
    .where(and(eq(clientSessions.id, id), gt(clientSessions.expiresAt, new Date())));
  if (!row || row.status !== 'active') return null;
  return row;
});

/**
 * Client connecté, vérifié en base à chaque requête : un compte suspendu perd l'accès
 * immédiatement, et un compte au mot de passe temporaire n'accède à rien d'autre que la page
 * de changement de mot de passe (null ici : pages, fichiers et actions sont refusés).
 */
export const getCurrentClient = cache(async (): Promise<ClientUser | null> => {
  const row = await getSessionClient();
  if (!row || row.mustChangePassword) return null;
  return { id: row.id, email: row.email, firstName: row.firstName, lastName: row.lastName };
});

export async function requireClient(): Promise<ClientUser> {
  const c = await getCurrentClient();
  if (c) return c;
  if ((await getSessionClient())?.mustChangePassword) redirect('/espace-client/premiere-connexion');
  redirect('/espace-client/connexion');
}

/** Page de première connexion : réservée à une session dont le mot de passe doit être changé. */
export async function requirePasswordChangeClient(): Promise<ClientUser> {
  const row = await getSessionClient();
  if (!row) redirect('/espace-client/connexion');
  if (!row.mustChangePassword) redirect('/espace-client');
  return { id: row.id, email: row.email, firstName: row.firstName, lastName: row.lastName };
}

export async function assertClient(): Promise<ClientUser> {
  const c = await getCurrentClient();
  if (!c) throw new ClientAuthError('Session expirée : reconnectez-vous.');
  return c;
}

/** Crée un jeton à usage unique ; les jetons précédents du même usage sont invalidés. */
export async function issueClientToken(clientId: string, purpose: keyof typeof TOKEN_TTL_HOURS, email?: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.update(clientTokens).set({ usedAt: new Date() }).where(and(eq(clientTokens.clientId, clientId), eq(clientTokens.purpose, purpose), isNull(clientTokens.usedAt)));
  await db.insert(clientTokens).values({ id: sha256(token), clientId, purpose, email: email ?? null, expiresAt: new Date(Date.now() + TOKEN_TTL_HOURS[purpose] * 3600 * 1000) });
  return token;
}

/** Vérifie un jeton sans le consommer (affichage d'un formulaire). */
export async function peekClientToken(raw: string, purpose: keyof typeof TOKEN_TTL_HOURS) {
  if (!raw || raw.length > 100) return null;
  const [row] = await db
    .select()
    .from(clientTokens)
    .where(and(eq(clientTokens.id, sha256(raw)), eq(clientTokens.purpose, purpose), isNull(clientTokens.usedAt), gt(clientTokens.expiresAt, new Date())));
  return row ?? null;
}

/** Consomme un jeton (une seule fois, de manière atomique). */
export async function consumeClientToken(raw: string, purpose: keyof typeof TOKEN_TTL_HOURS) {
  if (!raw || raw.length > 100) return null;
  const [row] = await db
    .update(clientTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(clientTokens.id, sha256(raw)), eq(clientTokens.purpose, purpose), isNull(clientTokens.usedAt), gt(clientTokens.expiresAt, new Date())))
    .returning();
  return row ?? null;
}
