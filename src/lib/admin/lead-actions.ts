'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { clientOnboardings, leadEvents, leads, leadStatusEnum } from '@/lib/db/schema';
import { assertPermission, AuthError } from '@/lib/auth/session';
import { anonymizedValues } from '@/lib/leads/service';
import type { ActionResult } from './action-result';

const uuid = z.uuid();
const deny = (e: unknown): ActionResult => ({ ok: false, message: e instanceof AuthError ? e.message : 'Non autorisé.' });

export async function updateLeadStatusAction(leadId: string, _: ActionResult, formData: FormData): Promise<ActionResult> {
  let user;
  try {
    user = await assertPermission('leads:write');
  } catch (e) {
    return deny(e);
  }
  const status = z.enum(leadStatusEnum.enumValues).safeParse(formData.get('status'));
  const note = z.string().trim().max(2000).catch('').parse(formData.get('note') ?? '');
  if (!uuid.safeParse(leadId).success || !status.success) return { ok: false, message: 'Données invalides.' };
  const [lead] = await db.select({ status: leads.status, anonymizedAt: leads.anonymizedAt }).from(leads).where(eq(leads.id, leadId));
  if (!lead) return { ok: false, message: 'Demande introuvable.' };
  if (lead.status === status.data && !note) return { ok: true, message: 'Statut inchangé.' };
  // « Gagné » = dossier réellement finalisé : il passe par la finalisation (conditions, contrat, client).
  if (status.data === 'won' && lead.status !== 'won') {
    const [ob] = await db.select({ id: clientOnboardings.id }).from(clientOnboardings).where(eq(clientOnboardings.leadId, leadId));
    if (!ob) return { ok: false, message: 'Le statut « Gagné » s’applique depuis « Finaliser le contrat », une fois toutes les conditions réunies.' };
  }
  await db.transaction(async (tx) => {
    await tx.update(leads).set({ status: status.data, lastActivityAt: new Date() }).where(eq(leads.id, leadId));
    await tx.insert(leadEvents).values({
      leadId,
      type: lead.status === status.data ? 'note' : 'status_changed',
      fromStatus: lead.status === status.data ? null : lead.status,
      toStatus: lead.status === status.data ? null : status.data,
      note: note || null,
      userId: user.id,
    });
  });
  revalidatePath(`/admin/demandes/${leadId}`);
  return { ok: true, message: 'Suivi mis à jour.' };
}

export async function addLeadNoteAction(leadId: string, _: ActionResult, formData: FormData): Promise<ActionResult> {
  let user;
  try {
    user = await assertPermission('leads:write');
  } catch (e) {
    return deny(e);
  }
  const note = z.string().trim().min(1, { error: 'Note vide.' }).max(4000).safeParse(formData.get('note'));
  if (!uuid.safeParse(leadId).success || !note.success) return { ok: false, message: 'Saisissez une note.' };
  await db.insert(leadEvents).values({ leadId, type: 'note', note: note.data, userId: user.id });
  await db.update(leads).set({ lastActivityAt: new Date() }).where(eq(leads.id, leadId));
  revalidatePath(`/admin/demandes/${leadId}`);
  return { ok: true, message: 'Note ajoutée.' };
}

/** Droit à l'effacement : supprime les données personnelles et garde une trace statistique. */
export async function anonymizeLeadAction(leadId: string): Promise<ActionResult> {
  let user;
  try {
    user = await assertPermission('leads:delete');
  } catch (e) {
    return deny(e);
  }
  if (!uuid.safeParse(leadId).success) return { ok: false, message: 'Identifiant invalide.' };
  await db.transaction(async (tx) => {
    await tx.update(leads).set(anonymizedValues()).where(eq(leads.id, leadId));
    await tx.delete(leadEvents).where(eq(leadEvents.leadId, leadId));
    await tx.insert(leadEvents).values({ leadId, type: 'anonymized', note: 'Anonymisation manuelle (demande RGPD)', userId: user.id });
  });
  revalidatePath(`/admin/demandes/${leadId}`);
  return { ok: true, message: 'Données personnelles effacées.' };
}

export async function deleteLeadAction(leadId: string): Promise<ActionResult> {
  try {
    await assertPermission('leads:delete');
  } catch (e) {
    return deny(e);
  }
  if (!uuid.safeParse(leadId).success) return { ok: false, message: 'Identifiant invalide.' };
  await db.delete(leads).where(eq(leads.id, leadId));
  redirect('/admin/demandes');
}
