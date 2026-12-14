import 'server-only';
import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { AuthError, type SessionUser } from '@/lib/auth/session';
import type { ActionResult } from '@/lib/admin/action-result';
import type { EcPermission } from '../config';
import { assertEc, getEcSettings } from '../server';
import { runQueue } from '../processing';

export const isUuid = (v: string) => z.uuid().safeParse(v).success;
export const str = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
export const opt = (fd: FormData, k: string) => str(fd, k) || null;
export const all = (fd: FormData, k: string) => fd.getAll(k).map(String).map((s) => s.trim()).filter(Boolean);
export const bool = (fd: FormData, k: string) => fd.get(k) === 'on' || fd.get(k) === 'true' || fd.get(k) === '1';
export const optNum = (fd: FormData, k: string): number | undefined => {
  const v = str(fd, k).replace(',', '.');
  if (!v) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
export const fail = (message: string, errors?: string[]): ActionResult => ({ ok: false, message, errors });
export const done = (message: string, id?: string): ActionResult => ({ ok: true, message, id });

export async function guard(permission: EcPermission): Promise<{ user: SessionUser } | { error: ActionResult }> {
  try {
    return { user: await assertEc(permission) };
  } catch (e) {
    return { error: fail(e instanceof AuthError ? e.message : 'Non autorisé.') };
  }
}

export function refresh(...paths: string[]) {
  for (const p of ['/admin/espace-client', ...paths]) revalidatePath(p);
}

/** Traite la file juste après la réponse (sans bloquer l'interface). */
export function processAfterResponse(onlyJobId?: string) {
  after(async () => {
    try {
      const { technical } = await getEcSettings();
      await runQueue(Math.min(technical.sliceSeconds, 240) * 1000, { onlyJobId, mode: 'manuel' });
    } catch (err) {
      console.error('[espace-client] traitement manuel', err);
    }
  });
}

/** Lignes « clé|libellé » ou « Nom: valeur » d'une zone de texte. */
export function lines(text: string, sep: string): [string, string][] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.indexOf(sep);
      return i < 0 ? [l, l] : [l.slice(0, i).trim(), l.slice(i + sep.length).trim()];
    });
}

export function slugify(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}
