'use server';

import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { veilleGroupNaf, veilleGroups } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { all, bool, guard, refresh, str, uuid } from './common';

const groupSchema = z.object({
  name: z.string().trim().min(2, { error: 'Nom trop court.' }).max(120),
  description: z.string().trim().max(2000),
});

export async function saveGroupAction(id: string | null, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('veille:groups');
  if ('error' in g) return g.error;
  const parsed = groupSchema.safeParse({ name: str(fd, 'name'), description: str(fd, 'description') });
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => i.message) };
  const codeIds = all(fd, 'nafCodeId').filter((x) => uuid.safeParse(x).success);
  try {
    const groupId = await db.transaction(async (tx) => {
      let gid = id;
      if (gid) {
        if (!uuid.safeParse(gid).success) throw new Error('Identifiant invalide.');
        await tx.update(veilleGroups).set({ ...parsed.data, active: bool(fd, 'active'), updatedAt: new Date() }).where(eq(veilleGroups.id, gid));
        await tx.delete(veilleGroupNaf).where(eq(veilleGroupNaf.groupId, gid));
      } else {
        const [row] = await tx.insert(veilleGroups).values({ ...parsed.data, active: true }).returning({ id: veilleGroups.id });
        gid = row!.id;
      }
      if (codeIds.length) await tx.insert(veilleGroupNaf).values(codeIds.map((nafCodeId) => ({ groupId: gid!, nafCodeId }))).onConflictDoNothing();
      return gid!;
    });
    refresh('/admin/veille/groupes', `/admin/veille/groupes/${groupId}`);
    return { ok: true, message: 'Groupe enregistré.', id: id ? undefined : groupId };
  } catch (err) {
    const msg = (err as Error).message;
    return { ok: false, message: /unique|duplicate/i.test(msg) ? 'Un groupe porte déjà ce nom.' : msg };
  }
}

export async function duplicateGroupAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:groups');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const [src] = await db.select().from(veilleGroups).where(eq(veilleGroups.id, id));
  if (!src) return { ok: false, message: 'Groupe introuvable.' };
  const codes = await db.select({ id: veilleGroupNaf.nafCodeId }).from(veilleGroupNaf).where(eq(veilleGroupNaf.groupId, id));
  const [copy] = await db.insert(veilleGroups).values({ name: `${src.name} (copie ${new Date().toLocaleString('fr-FR')})`, description: src.description, active: false }).returning({ id: veilleGroups.id });
  if (codes.length) await db.insert(veilleGroupNaf).values(codes.map((c) => ({ groupId: copy!.id, nafCodeId: c.id })));
  refresh('/admin/veille/groupes');
  return { ok: true, message: 'Groupe dupliqué (inactif).', id: copy!.id };
}

export async function deleteGroupAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:groups');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  await db.delete(veilleGroups).where(eq(veilleGroups.id, id));
  refresh('/admin/veille/groupes');
  return { ok: true, message: 'Groupe supprimé.' };
}
