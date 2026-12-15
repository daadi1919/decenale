import 'server-only';
/**
 * Accès serveur de l'espace client côté back-office : réglages, droits (vérifiés côté serveur),
 * journal technique. Les comptes clients ont leur propre session (voir client-auth.ts).
 */
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { ecLogs, settings } from '@/lib/db/schema';
import { AuthError, getCurrentUser, type SessionUser } from '@/lib/auth/session';
import { canEc, EC_SETTINGS_KEY, parseEcSettings, type EcPermission, type EcSettings } from './config';

export const getEcSettings = cache(async (): Promise<EcSettings> => {
  const [row] = await db.select().from(settings).where(eq(settings.key, EC_SETTINGS_KEY));
  return parseEcSettings(row?.value);
});

export async function saveEcSettings(value: EcSettings) {
  const v = value as unknown as Record<string, unknown>;
  await db.insert(settings).values({ key: EC_SETTINGS_KEY, value: v }).onConflictDoUpdate({ target: settings.key, set: { value: v, updatedAt: new Date() } });
}

export async function hasEc(user: SessionUser, permission: EcPermission) {
  return canEc(user.role, permission, (await getEcSettings()).rolePermissions);
}

export async function requireEc(permission: EcPermission): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/admin/login');
  if (!(await hasEc(user, permission))) redirect('/admin?refus=1');
  return user;
}

export async function assertEc(permission: EcPermission): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new AuthError('Session expirée : reconnectez-vous.');
  if (!(await hasEc(user, permission))) throw new AuthError('Action non autorisée pour votre rôle.');
  return user;
}

export async function ecLog(
  level: 'info' | 'warning' | 'error',
  scope: string,
  message: string,
  extra: { data?: Record<string, unknown>; partnerId?: string | null; claimId?: string | null; jobId?: string | null } = {},
) {
  try {
    await db.insert(ecLogs).values({ level, scope, message: message.slice(0, 2000), data: extra.data, partnerId: extra.partnerId ?? null, claimId: extra.claimId ?? null, jobId: extra.jobId ?? null });
  } catch (err) {
    console.error('[espace-client] journal', err);
  }
}

/**
 * URL publique du site (liens des e-mails), issue de la configuration : NEXT_PUBLIC_SITE_URL,
 * sinon le domaine de production déclaré sur Vercel, sinon l'URL du déploiement.
 */
export function siteBaseUrl(): string {
  const env =
    process.env.NEXT_PUBLIC_SITE_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '') ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000');
  return env.replace(/\/+$/, '');
}
