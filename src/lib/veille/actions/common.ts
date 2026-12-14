import 'server-only';
import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { AuthError, type SessionUser } from '@/lib/auth/session';
import type { ActionResult } from '@/lib/admin/action-result';
import { assertVeille, webCtx } from '../server';
import type { VeillePermission } from '../permissions';
import { runTick } from '../engine/tick';

export const uuid = z.uuid();
export const deny = (e: unknown): ActionResult => ({ ok: false, message: e instanceof AuthError ? e.message : 'Non autorisé.' });

export async function guard(permission: VeillePermission): Promise<{ user: SessionUser } | { error: ActionResult }> {
  try {
    return { user: await assertVeille(permission) };
  } catch (e) {
    return { error: deny(e) };
  }
}

export const str = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
export const all = (fd: FormData, k: string) => fd.getAll(k).map(String).map((s) => s.trim()).filter(Boolean);
export const bool = (fd: FormData, k: string) => fd.get(k) === 'on' || fd.get(k) === 'true' || fd.get(k) === '1';
export const optInt = (fd: FormData, k: string) => {
  const v = str(fd, k);
  if (!v) return undefined;
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
};

export function refresh(...paths: string[]) {
  for (const p of ['/admin/veille', ...paths]) revalidatePath(p);
}

/** Exécute une tranche de traitement après la réponse (sans bloquer l'interface). */
export function runAfterResponse(jobId?: string) {
  after(async () => {
    try {
      const ctx = await webCtx(240_000, 'manuel');
      await runTick(ctx, { onlyJobId: jobId, schedule: false });
    } catch (err) {
      console.error('[veille] exécution différée', err);
    }
  });
}
