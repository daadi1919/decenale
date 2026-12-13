'use server';

import { redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { assertPermission, AuthError } from '@/lib/auth/session';
import { invalidateContent } from '@/lib/cache';
import { getEntity } from './entities';
import type { ActionResult } from './action-result';

const uuid = z.uuid();

function zodMessages(err: z.ZodError) {
  return [...new Set(err.issues.map((i) => i.message))];
}

export async function saveEntityAction(entityKey: string, id: string | null, _: ActionResult, formData: FormData): Promise<ActionResult> {
  const cfg = getEntity(entityKey);
  if (!cfg) return { ok: false, message: 'Type de contenu inconnu.' };
  try {
    await assertPermission(cfg.permission);
  } catch (e) {
    return { ok: false, message: e instanceof AuthError ? e.message : 'Non autorisé.' };
  }
  if (id && !uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get('payload') ?? '{}'));
  } catch {
    return { ok: false, message: 'Données illisibles.' };
  }
  const parsed = cfg.schema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: 'Vérifiez le formulaire.', errors: zodMessages(parsed.error) };

  const table = cfg.table as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const existing = id ? ((await db.select().from(table).where(eq(table.id, id)))[0] ?? null) : null;
  if (id && !existing) return { ok: false, message: 'Élément introuvable.' };

  const data = cfg.prepare ? cfg.prepare(parsed.data, existing) : parsed.data;
  const problems = cfg.check?.(data, existing) ?? [];
  if (problems.length) return { ok: false, message: 'Enregistrement refusé.', errors: problems };

  try {
    if (existing) {
      await db.update(table).set(data).where(eq(table.id, id));
      invalidateContent();
      return { ok: true, message: 'Modifications enregistrées.' };
    }
    const [row] = await db.insert(table).values(data).returning({ id: table.id });
    invalidateContent();
    return { ok: true, message: 'Créé.', id: row.id };
  } catch (err) {
    const code = (err as { code?: string; cause?: { code?: string } }).code ?? (err as { cause?: { code?: string } }).cause?.code;
    if (code === '23505') return { ok: false, message: 'Cette adresse ou cet identifiant est déjà utilisé.' };
    console.error('[admin] enregistrement', entityKey, err);
    return { ok: false, message: 'Enregistrement impossible.' };
  }
}

export async function deleteEntityAction(entityKey: string, id: string): Promise<ActionResult> {
  const cfg = getEntity(entityKey);
  if (!cfg) return { ok: false, message: 'Type de contenu inconnu.' };
  try {
    await assertPermission(cfg.permission);
  } catch (e) {
    return { ok: false, message: e instanceof AuthError ? e.message : 'Non autorisé.' };
  }
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const table = cfg.table as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const [row] = await db.select().from(table).where(eq(table.id, id));
  if (!row) return { ok: false, message: 'Élément introuvable.' };
  const refusal = cfg.canDelete?.(row);
  if (refusal) return { ok: false, message: refusal };
  await db.delete(table).where(eq(table.id, id));
  invalidateContent();
  redirect(`/admin/${entityKey}`);
}
