'use server';

import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { veilleOpportunityStatuses, veillePriorities, veilleScoringCriteria, veilleScoringThresholds } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { assertPermission } from '@/lib/auth/session';
import { VEILLE_PERMISSION_VALUES, type VeillePermission } from '../permissions';
import { RULE_OPERATORS, SCORING_FIELDS, type RuleCondition } from '../types';
import { getVeilleSettings, saveVeilleSettings } from '../server';
import { all, bool, deny, guard, refresh, str, uuid } from './common';

/** Droits par rôle et réglages techniques : réservé aux administrateurs (paramètres du site). */
export async function saveVeilleSettingsAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    await assertPermission('settings:write');
  } catch (e) {
    return deny(e);
  }
  const current = await getVeilleSettings();
  const perms = (role: string) => all(fd, `perm_${role}`).filter((p): p is VeillePermission => (VEILLE_PERMISSION_VALUES as string[]).includes(p));
  const n = (k: string) => Number(str(fd, k));
  const next = {
    rolePermissions: { editor: perms('editor'), sales: perms('sales') },
    technical: {
      sliceSeconds: n('sliceSeconds'),
      pageSize: n('pageSize'),
      jobMaxAttempts: n('jobMaxAttempts'),
      websiteMaxPages: n('websiteMaxPages'),
      userAgentContact: str(fd, 'userAgentContact'),
    },
    compliance: { officersInTransfers: bool(fd, 'officersInTransfers'), officersInExports: bool(fd, 'officersInExports') },
  };
  const schema = z.object({
    sliceSeconds: z.number().int().min(20).max(780),
    pageSize: z.number().int().min(1).max(1000),
    jobMaxAttempts: z.number().int().min(1).max(20),
    websiteMaxPages: z.number().int().min(1).max(15),
  });
  const check = schema.safeParse(next.technical);
  if (!check.success) return { ok: false, message: 'Réglages techniques hors limites.', errors: check.error.issues.map((i) => `${String(i.path[0])} : ${i.message}`) };
  await saveVeilleSettings({ ...current, ...next });
  refresh('/admin/veille/parametres');
  return { ok: true, message: 'Paramètres enregistrés.' };
}

const labelSchema = z.string().trim().min(1, { error: 'Libellé requis.' }).max(80);
const color = (v: string) => (/^#[0-9a-f]{6}$/i.test(v) ? v : null);

export async function savePriorityAction(id: string | null, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('veille:scoring');
  if ('error' in g) return g.error;
  const label = labelSchema.safeParse(str(fd, 'label'));
  const rank = Number(str(fd, 'rank'));
  if (!label.success || !Number.isInteger(rank)) return { ok: false, message: 'Libellé et rang (entier) requis.' };
  try {
    if (id && uuid.safeParse(id).success) await db.update(veillePriorities).set({ label: label.data, rank, color: color(str(fd, 'color')), updatedAt: new Date() }).where(eq(veillePriorities.id, id));
    else await db.insert(veillePriorities).values({ label: label.data, rank, color: color(str(fd, 'color')) });
  } catch {
    return { ok: false, message: 'Ce libellé existe déjà.' };
  }
  refresh('/admin/veille/parametres');
  return { ok: true, message: 'Priorité enregistrée.' };
}

export async function deletePriorityAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:scoring');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  await db.delete(veillePriorities).where(eq(veillePriorities.id, id));
  refresh('/admin/veille/parametres');
  return { ok: true, message: 'Priorité supprimée.' };
}

export async function saveStatusAction(id: string | null, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('veille:scoring');
  if ('error' in g) return g.error;
  const label = labelSchema.safeParse(str(fd, 'label'));
  const position = Number(str(fd, 'position'));
  if (!label.success || !Number.isInteger(position)) return { ok: false, message: 'Libellé et position (entier) requis.' };
  const values = { label: label.data, position, closed: bool(fd, 'closed'), color: color(str(fd, 'color')) };
  try {
    if (id && uuid.safeParse(id).success) await db.update(veilleOpportunityStatuses).set({ ...values, updatedAt: new Date() }).where(eq(veilleOpportunityStatuses.id, id));
    else await db.insert(veilleOpportunityStatuses).values(values);
  } catch {
    return { ok: false, message: 'Ce libellé existe déjà.' };
  }
  refresh('/admin/veille/parametres', '/admin/veille/opportunites');
  return { ok: true, message: 'Statut enregistré.' };
}

export async function deleteStatusAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:scoring');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  await db.delete(veilleOpportunityStatuses).where(eq(veilleOpportunityStatuses.id, id));
  refresh('/admin/veille/parametres', '/admin/veille/opportunites');
  return { ok: true, message: 'Statut supprimé (les opportunités concernées passent « sans statut »).' };
}

export async function saveCriterionAction(id: string | null, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('veille:scoring');
  if ('error' in g) return g.error;
  const name = labelSchema.safeParse(str(fd, 'name'));
  const field = str(fd, 'field');
  const operator = str(fd, 'operator');
  const weight = Number(str(fd, 'weight'));
  if (!name.success || !SCORING_FIELDS.some((f) => f.value === field) || !RULE_OPERATORS.some((o) => o.value === operator) || !Number.isInteger(weight)) {
    return { ok: false, message: 'Nom, champ, opérateur et pondération (entier) requis.' };
  }
  const condition: RuleCondition = { field: field as RuleCondition['field'], operator: operator as RuleCondition['operator'], value: str(fd, 'value') || undefined };
  const values = { name: name.data, description: str(fd, 'description'), enabled: bool(fd, 'enabled'), condition, weight };
  if (id && uuid.safeParse(id).success) await db.update(veilleScoringCriteria).set({ ...values, updatedAt: new Date() }).where(eq(veilleScoringCriteria.id, id));
  else await db.insert(veilleScoringCriteria).values(values);
  refresh('/admin/veille/parametres');
  return { ok: true, message: 'Critère enregistré. Les scores sont recalculés à la prochaine mise à jour de chaque fiche.' };
}

export async function deleteCriterionAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:scoring');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  await db.delete(veilleScoringCriteria).where(eq(veilleScoringCriteria.id, id));
  refresh('/admin/veille/parametres');
  return { ok: true, message: 'Critère supprimé.' };
}

export async function saveThresholdAction(id: string | null, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('veille:scoring');
  if ('error' in g) return g.error;
  const minScore = Number(str(fd, 'minScore'));
  const priorityId = str(fd, 'priorityId');
  if (!Number.isInteger(minScore) || !uuid.safeParse(priorityId).success) return { ok: false, message: 'Score minimal (entier) et priorité requis.' };
  const values = { minScore, priorityId, qualifies: bool(fd, 'qualifies') };
  try {
    if (id && uuid.safeParse(id).success) await db.update(veilleScoringThresholds).set({ ...values, updatedAt: new Date() }).where(eq(veilleScoringThresholds.id, id));
    else await db.insert(veilleScoringThresholds).values(values);
  } catch {
    return { ok: false, message: 'Un seuil existe déjà pour ce score.' };
  }
  refresh('/admin/veille/parametres');
  return { ok: true, message: 'Seuil enregistré.' };
}

export async function deleteThresholdAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:scoring');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  await db.delete(veilleScoringThresholds).where(eq(veilleScoringThresholds.id, id));
  refresh('/admin/veille/parametres');
  return { ok: true, message: 'Seuil supprimé.' };
}
