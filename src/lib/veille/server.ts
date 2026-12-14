import 'server-only';
/**
 * Accès serveur du module de veille : droits (contrôlés côté serveur), paramètres,
 * contexte d'exécution du moteur depuis le back-office.
 */
import { randomUUID } from 'node:crypto';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { settings } from '@/lib/db/schema';
import { AuthError, getCurrentUser, type SessionUser } from '@/lib/auth/session';
import { canVeille, type VeillePermission } from './permissions';
import { parseVeilleSettings, VEILLE_SETTINGS_KEY, type VeilleSettings } from './settings';
import { createCtx, type Ctx } from './engine/context';

export const getVeilleSettings = cache(async (): Promise<VeilleSettings> => {
  const [row] = await db.select().from(settings).where(eq(settings.key, VEILLE_SETTINGS_KEY));
  return parseVeilleSettings(row?.value);
});

export async function saveVeilleSettings(value: VeilleSettings) {
  const v = value as unknown as Record<string, unknown>;
  await db.insert(settings).values({ key: VEILLE_SETTINGS_KEY, value: v }).onConflictDoUpdate({ target: settings.key, set: { value: v, updatedAt: new Date() } });
}

export async function hasVeille(user: SessionUser, permission: VeillePermission) {
  const s = await getVeilleSettings();
  return canVeille(user.role, permission, s.rolePermissions);
}

/** Pages : redirige si l'utilisateur n'a pas le droit. */
export async function requireVeille(permission: VeillePermission): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/admin/login');
  if (!(await hasVeille(user, permission))) redirect('/admin?refus=1');
  return user;
}

/** Server Actions et routes : lève une erreur au lieu de rediriger. */
export async function assertVeille(permission: VeillePermission): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new AuthError('Session expirée : reconnectez-vous.');
  if (!(await hasVeille(user, permission))) throw new AuthError('Action non autorisée pour votre rôle.');
  return user;
}

export async function webCtx(budgetMs: number, mode = 'web'): Promise<Ctx> {
  return createCtx({ db, settings: await getVeilleSettings(), workerId: `${mode}:${randomUUID().slice(0, 8)}`, budgetMs });
}
