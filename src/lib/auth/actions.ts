'use server';

import { redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { rateLimit } from '@/lib/security/rate-limit';
import { getClientIp, hashIp } from '@/lib/security/request';
import { createSession, destroySession } from './session';
import { verifyPassword } from './password';
import { safeAdminNext } from './next-path';

const loginSchema = z.object({
  email: z.email().max(254).transform((v) => v.trim().toLowerCase()),
  password: z.string().min(1).max(200),
});

// Hachage factice pour un temps de réponse constant si le compte n'existe pas.
const DUMMY_HASH = 'scrypt$32768$8$1$c2FsdHNhbHRzYWx0c2FsdA$' + 'A'.repeat(86);

export async function loginAction(_: unknown, formData: FormData): Promise<{ error?: string }> {
  const parsed = loginSchema.safeParse({ email: formData.get('email'), password: formData.get('password') });
  if (!parsed.success) return { error: 'Identifiants invalides.' };
  const { email, password } = parsed.data;

  const ip = hashIp(await getClientIp());
  const allowed = (await rateLimit(`login:ip:${ip}`, 10, 900)) && (await rateLimit(`login:email:${email}`, 5, 900));
  if (!allowed) return { error: 'Trop de tentatives. Réessayez dans 15 minutes.' };

  const [user] = await db.select().from(users).where(eq(users.email, email));
  const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid || !user.active) return { error: 'Identifiants invalides.' };

  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await createSession(user.id);
  redirect(safeAdminNext(formData.get('next')));
}

export async function logoutAction() {
  await destroySession();
  redirect('/admin/login');
}
