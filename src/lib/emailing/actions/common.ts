import 'server-only';
import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { AuthError, type SessionUser } from '@/lib/auth/session';
import type { ActionResult } from '@/lib/admin/action-result';
import type { MailPermission } from '../config';
import { assertMail, engineDeps } from '../server';
import { runEmailingTick } from '../engine/tick';

export const uuid = z.uuid();
export const deny = (e: unknown): ActionResult => ({ ok: false, message: e instanceof AuthError ? e.message : 'Non autorisé.' });

export async function guard(permission: MailPermission): Promise<{ user: SessionUser } | { error: ActionResult }> {
  try {
    return { user: await assertMail(permission) };
  } catch (e) {
    return { error: deny(e) };
  }
}

export const str = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
export const opt = (fd: FormData, k: string) => str(fd, k) || null;
export const all = (fd: FormData, k: string) => fd.getAll(k).map(String).map((s) => s.trim()).filter(Boolean);
export const bool = (fd: FormData, k: string) => fd.get(k) === 'on' || fd.get(k) === 'true' || fd.get(k) === '1';
export const int = (fd: FormData, k: string): number | null | typeof NaN => {
  const v = str(fd, k);
  if (!v) return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
};
export const ids = (fd: FormData, k = 'ids') => all(fd, k).filter((x) => uuid.safeParse(x).success);

export function refresh(...paths: string[]) {
  for (const p of ['/admin/emailing', ...paths]) revalidatePath(p);
}

/** Exécute une tranche du moteur après la réponse (sans bloquer l'interface). */
export function tickAfterResponse() {
  after(async () => {
    try {
      await runEmailingTick(await engineDeps(240_000, 'manuel'));
    } catch (err) {
      console.error('[emailing] exécution différée', (err as Error).message);
    }
  });
}

export const errMessage = (err: unknown) => {
  const m = (err as Error).message ?? '';
  return /unique|duplicate/i.test(m) ? 'Cette valeur existe déjà.' : m.slice(0, 300) || 'Erreur inattendue.';
};
