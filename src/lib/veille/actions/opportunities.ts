'use server';

import { eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { veilleOpportunities, veilleOpportunityStatuses, veillePriorities } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { enqueueJob } from '../engine/jobs';
import { transferOpportunity } from '../engine/transfer';
import { getVeilleSettings, webCtx } from '../server';
import { all, guard, refresh, runAfterResponse, str, uuid } from './common';

const INLINE_TRANSFER_MAX = 20;

export async function updateOpportunityAction(id: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('veille:opportunities');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const statusId = str(fd, 'statusId');
  const priorityId = str(fd, 'priorityId');
  await db
    .update(veilleOpportunities)
    .set({
      statusId: uuid.safeParse(statusId).success ? statusId : null,
      priorityId: uuid.safeParse(priorityId).success ? priorityId : null,
      notes: str(fd, 'notes').slice(0, 8000),
      updatedAt: new Date(),
    })
    .where(eq(veilleOpportunities.id, id));
  refresh('/admin/veille/opportunites', `/admin/veille/opportunites/${id}`);
  return { ok: true, message: 'Opportunité mise à jour.' };
}

/** Déplacement dans le Kanban (statut configurable) ; null = sans statut. */
export async function moveOpportunityAction(id: string, statusId: string | null): Promise<ActionResult> {
  const g = await guard('veille:opportunities');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success || (statusId !== null && !uuid.safeParse(statusId).success)) return { ok: false, message: 'Données invalides.' };
  if (statusId) {
    const [s] = await db.select({ id: veilleOpportunityStatuses.id }).from(veilleOpportunityStatuses).where(eq(veilleOpportunityStatuses.id, statusId));
    if (!s) return { ok: false, message: 'Statut introuvable.' };
  }
  await db.update(veilleOpportunities).set({ statusId, updatedAt: new Date() }).where(eq(veilleOpportunities.id, id));
  refresh('/admin/veille/opportunites');
  return { ok: true };
}

export async function deleteOpportunityAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:opportunities');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  await db.delete(veilleOpportunities).where(eq(veilleOpportunities.id, id));
  refresh('/admin/veille/opportunites');
  return { ok: true, message: 'Opportunité supprimée (la demande éventuellement créée est conservée).' };
}

export async function transferOpportunityAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:transfer');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const r = await transferOpportunity(await webCtx(20_000), id, g.user.id);
  refresh('/admin/veille/opportunites', `/admin/veille/opportunites/${id}`, '/admin/demandes');
  if (r.status === 'transferred') return { ok: true, message: 'Prospect sortant créé dans les demandes.' };
  if (r.status === 'linked_existing') return { ok: true, message: 'Opportunité rattachée à la demande existante de cette entreprise.' };
  return { ok: false, message: 'reason' in r ? r.reason : 'Transfert impossible.' };
}

/** Actions groupées sur la sélection du tableau. */
export async function bulkOpportunitiesAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const ids = all(fd, 'ids').filter((x) => uuid.safeParse(x).success);
  const op = str(fd, 'op');
  if (!ids.length) return { ok: false, message: 'Aucune opportunité sélectionnée.' };
  if (op === 'transfer') {
    const g = await guard('veille:transfer');
    if ('error' in g) return g.error;
    if (ids.length <= INLINE_TRANSFER_MAX) {
      const ctx = await webCtx(60_000);
      const counts: Record<string, number> = {};
      for (const id of ids) {
        const r = await transferOpportunity(ctx, id, g.user.id);
        counts[r.status] = (counts[r.status] ?? 0) + 1;
      }
      refresh('/admin/veille/opportunites', '/admin/demandes');
      return { ok: true, message: `Transférées : ${counts.transferred ?? 0}, rattachées : ${counts.linked_existing ?? 0}, refusées : ${counts.refused ?? 0}, déjà transmises : ${counts.already ?? 0}.` };
    }
    const settings = await getVeilleSettings();
    const { job } = await enqueueJob(db, { type: 'transfer', payload: { opportunityIds: ids, userId: g.user.id }, trigger: 'manual', maxAttempts: settings.technical.jobMaxAttempts, createdById: g.user.id });
    runAfterResponse(job.id);
    refresh('/admin/veille/opportunites', '/admin/veille/journaux');
    return { ok: true, message: `${ids.length} transferts programmés en arrière-plan.` };
  }
  const g = await guard('veille:opportunities');
  if ('error' in g) return g.error;
  if (op === 'status' || op === 'priority') {
    const value = str(fd, op === 'status' ? 'bulkStatusId' : 'bulkPriorityId');
    const valid = uuid.safeParse(value).success;
    if (value && !valid) return { ok: false, message: 'Valeur invalide.' };
    if (valid) {
      const table = op === 'status' ? veilleOpportunityStatuses : veillePriorities;
      const [exists] = await db.select({ id: table.id }).from(table).where(eq(table.id, value));
      if (!exists) return { ok: false, message: 'Valeur introuvable.' };
    }
    await db
      .update(veilleOpportunities)
      .set(op === 'status' ? { statusId: valid ? value : null, updatedAt: new Date() } : { priorityId: valid ? value : null, updatedAt: new Date() })
      .where(inArray(veilleOpportunities.id, ids));
    refresh('/admin/veille/opportunites');
    return { ok: true, message: `${ids.length} opportunité(s) mise(s) à jour.` };
  }
  return { ok: false, message: 'Action inconnue.' };
}
