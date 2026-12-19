'use server';

import { and, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { mailCampaignLists, mailCampaigns, mailListMembers, mailLists } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { FILTER_KEYS, parseFilters } from '../engine/filters';
import { errMessage, guard, refresh, str, uuid } from './common';

const schema = z.object({
  name: z.string().trim().min(2, { error: 'Nom trop court.' }).max(150),
  description: z.string().trim().max(2000),
  kind: z.enum(['manual', 'dynamic']),
});

export async function saveListAction(id: string | null, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:contacts');
  if ('error' in g) return g.error;
  if (id && !uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const parsed = schema.safeParse({ name: str(fd, 'name'), description: str(fd, 'description'), kind: str(fd, 'kind') || 'manual' });
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => i.message) };
  const raw: Record<string, string> = {};
  for (const k of FILTER_KEYS) if (str(fd, `f_${k}`)) raw[k] = str(fd, `f_${k}`);
  const criteria = parseFilters(raw);
  if (parsed.data.kind === 'dynamic' && !Object.keys(criteria).length) return { ok: false, message: 'Une liste dynamique doit comporter au moins un critère.' };
  try {
    let listId = id;
    if (id) {
      const [cur] = await db.select().from(mailLists).where(eq(mailLists.id, id));
      if (!cur) return { ok: false, message: 'Liste introuvable.' };
      if (cur.kind !== parsed.data.kind && cur.kind === 'manual') await db.delete(mailListMembers).where(eq(mailListMembers.listId, id));
      await db.update(mailLists).set({ ...parsed.data, criteria, updatedAt: new Date() }).where(eq(mailLists.id, id));
    } else listId = (await db.insert(mailLists).values({ ...parsed.data, criteria }).returning({ id: mailLists.id }))[0]!.id;
    refresh('/admin/emailing/listes', `/admin/emailing/listes/${listId}`);
    return { ok: true, message: 'Liste enregistrée.', id: id ? undefined : listId! };
  } catch (err) {
    return { ok: false, message: /unique|duplicate/i.test((err as Error).message) ? 'Une liste porte déjà ce nom.' : errMessage(err) };
  }
}

export async function deleteListAction(id: string): Promise<ActionResult> {
  const g = await guard('mail:contacts');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const used = await db
    .select({ id: mailCampaigns.id, status: mailCampaigns.status })
    .from(mailCampaignLists)
    .innerJoin(mailCampaigns, eq(mailCampaigns.id, mailCampaignLists.campaignId))
    .where(and(eq(mailCampaignLists.listId, id), ne(mailCampaigns.status, 'draft')));
  if (used.length) return { ok: false, message: 'Cette liste est utilisée par une campagne lancée : elle ne peut pas être supprimée.' };
  const drafts = await db.select({ id: mailCampaignLists.campaignId }).from(mailCampaignLists).where(eq(mailCampaignLists.listId, id));
  if (drafts.length) await db.delete(mailCampaignLists).where(and(eq(mailCampaignLists.listId, id), inArray(mailCampaignLists.campaignId, drafts.map((d) => d.id))));
  await db.delete(mailLists).where(eq(mailLists.id, id));
  refresh('/admin/emailing/listes');
  return { ok: true, message: 'Liste supprimée (les contacts sont conservés).' };
}

export async function removeMemberAction(listId: string, contactId: string): Promise<ActionResult> {
  const g = await guard('mail:contacts');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(listId).success || !uuid.safeParse(contactId).success) return { ok: false, message: 'Identifiant invalide.' };
  await db.delete(mailListMembers).where(and(eq(mailListMembers.listId, listId), eq(mailListMembers.contactId, contactId)));
  refresh(`/admin/emailing/listes/${listId}`);
  return { ok: true, message: 'Contact retiré de la liste.' };
}
