'use server';

import { del, put } from '@vercel/blob';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { media } from '@/lib/db/schema';
import { assertPermission, AuthError } from '@/lib/auth/session';
import { invalidateContent } from '@/lib/cache';
import type { ActionResult } from './action-result';

const ALLOWED = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/avif', 'avif'],
  ['image/gif', 'gif'],
  ['application/pdf', 'pdf'],
]);
const MAX_BYTES = 4 * 1024 * 1024;

const fail = (err: unknown): ActionResult => ({ ok: false, message: err instanceof AuthError ? err.message : 'Action impossible.' });

export async function listMediaAction(): Promise<{ items: { id: string; url: string; alt: string; contentType: string }[] } | { error: string }> {
  try {
    await assertPermission('media:write');
  } catch (e) {
    return { error: e instanceof AuthError ? e.message : 'Erreur' };
  }
  const items = await db
    .select({ id: media.id, url: media.url, alt: media.alt, contentType: media.contentType })
    .from(media)
    .orderBy(desc(media.createdAt))
    .limit(200);
  return { items };
}

export async function uploadMediaAction(_: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    await assertPermission('media:write');
  } catch (e) {
    return fail(e);
  }
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return { ok: false, message: 'Stockage non configuré : ajoutez un Blob Store Vercel (BLOB_READ_WRITE_TOKEN).' };
  }
  const file = formData.get('file');
  const alt = z.string().max(300).catch('').parse(formData.get('alt') ?? '');
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: 'Choisissez un fichier.' };
  const ext = ALLOWED.get(file.type);
  if (!ext) return { ok: false, message: 'Format non accepté (JPEG, PNG, WebP, AVIF, GIF ou PDF).' };
  if (file.size > MAX_BYTES) return { ok: false, message: 'Fichier trop lourd (4 Mo maximum).' };

  const base = file.name.replace(/\.[^.]+$/, '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'media';
  const blob = await put(`medias/${base}.${ext}`, file, { access: 'public', addRandomSuffix: true, contentType: file.type });
  await db.insert(media).values({ url: blob.url, pathname: blob.pathname, alt, contentType: file.type, size: file.size });
  invalidateContent();
  return { ok: true, message: 'Fichier téléversé.' };
}

export async function updateMediaAltAction(_: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    await assertPermission('media:write');
  } catch (e) {
    return fail(e);
  }
  const id = z.uuid().safeParse(formData.get('id'));
  const alt = z.string().max(300).safeParse(formData.get('alt'));
  if (!id.success || !alt.success) return { ok: false, message: 'Données invalides.' };
  await db.update(media).set({ alt: alt.data.trim() }).where(eq(media.id, id.data));
  return { ok: true, message: 'Texte alternatif enregistré.' };
}

export async function deleteMediaAction(id: string): Promise<ActionResult> {
  try {
    await assertPermission('media:write');
  } catch (e) {
    return fail(e);
  }
  if (!z.uuid().safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const [row] = await db.select().from(media).where(eq(media.id, id));
  if (!row) return { ok: false, message: 'Média introuvable.' };
  if (process.env.BLOB_READ_WRITE_TOKEN) await del(row.url);
  await db.delete(media).where(eq(media.id, id));
  invalidateContent();
  return { ok: true, message: 'Média supprimé.' };
}
