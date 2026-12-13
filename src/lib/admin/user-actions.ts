'use server';

import { revalidatePath } from 'next/cache';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { roleEnum, users } from '@/lib/db/schema';
import { assertPermission, AuthError, destroyUserSessions, getCurrentUser } from '@/lib/auth/session';
import { hashPassword, PASSWORD_MIN_LENGTH, verifyPassword } from '@/lib/auth/password';
import type { ActionResult } from './action-result';

const deny = (e: unknown): ActionResult => ({ ok: false, message: e instanceof AuthError ? e.message : 'Non autorisé.' });
const password = z.string().min(PASSWORD_MIN_LENGTH, { error: `Mot de passe : ${PASSWORD_MIN_LENGTH} caractères minimum.` }).max(200);

export async function createUserAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    await assertPermission('users:manage');
  } catch (e) {
    return deny(e);
  }
  const parsed = z
    .object({
      email: z.email({ error: 'E-mail invalide.' }).transform((v) => v.trim().toLowerCase()),
      name: z.string().trim().min(1, { error: 'Nom obligatoire.' }).max(120),
      role: z.enum(roleEnum.enumValues),
      password,
    })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { ok: false, message: 'Vérifiez le formulaire.', errors: parsed.error.issues.map((i) => i.message) };
  try {
    await db.insert(users).values({ ...parsed.data, passwordHash: await hashPassword(parsed.data.password) });
  } catch (err) {
    if ((err as { code?: string }).code === '23505' || (err as { cause?: { code?: string } }).cause?.code === '23505') return { ok: false, message: 'Un compte existe déjà avec cet e-mail.' };
    throw err;
  }
  revalidatePath('/admin/utilisateurs');
  return { ok: true, message: 'Compte créé. Transmettez le mot de passe par un canal sûr.' };
}

export async function updateUserAction(userId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  let me;
  try {
    me = await assertPermission('users:manage');
  } catch (e) {
    return deny(e);
  }
  const parsed = z
    .object({ role: z.enum(roleEnum.enumValues), active: z.literal('on').optional(), password: z.string().max(200).optional() })
    .safeParse(Object.fromEntries(fd));
  if (!z.uuid().safeParse(userId).success || !parsed.success) return { ok: false, message: 'Données invalides.' };
  const active = parsed.data.active === 'on';
  if (userId === me.id && (!active || parsed.data.role !== 'admin')) return { ok: false, message: 'Vous ne pouvez pas retirer vos propres droits d’administrateur.' };
  const patch: Partial<typeof users.$inferInsert> = { role: parsed.data.role, active };
  if (parsed.data.password) {
    const p = password.safeParse(parsed.data.password);
    if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
    patch.passwordHash = await hashPassword(p.data);
  }
  await db.update(users).set(patch).where(eq(users.id, userId));
  if (!active || parsed.data.password) await destroyUserSessions(userId);
  revalidatePath('/admin/utilisateurs');
  return { ok: true, message: 'Compte mis à jour.' };
}

export async function changeOwnPasswordAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await getCurrentUser();
  if (!me) return { ok: false, message: 'Session expirée.' };
  const current = String(fd.get('current') ?? '');
  const next = password.safeParse(fd.get('next'));
  if (!next.success) return { ok: false, message: next.error.issues[0]!.message };
  if (next.data !== fd.get('confirm')) return { ok: false, message: 'La confirmation ne correspond pas.' };
  const [row] = await db.select().from(users).where(eq(users.id, me.id));
  if (!row || !(await verifyPassword(current, row.passwordHash))) return { ok: false, message: 'Mot de passe actuel incorrect.' };
  await db.update(users).set({ passwordHash: await hashPassword(next.data) }).where(eq(users.id, me.id));
  return { ok: true, message: 'Mot de passe modifié.' };
}
