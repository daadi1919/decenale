'use server';

import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { veilleJobs } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { guard, refresh, runAfterResponse, uuid } from './common';

const PATHS = ['/admin/veille/journaux'];

export async function pauseJobAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:run');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  // Une tâche en cours s'arrête proprement à la fin de la page en cours de traitement.
  const r = await db.update(veilleJobs).set({ status: 'paused' }).where(and(eq(veilleJobs.id, id), inArray(veilleJobs.status, ['queued', 'running']))).returning({ id: veilleJobs.id });
  refresh(...PATHS);
  return r.length ? { ok: true, message: 'Tâche suspendue.' } : { ok: false, message: 'Tâche non suspendable.' };
}

export async function resumeJobAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:run');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const r = await db
    .update(veilleJobs)
    .set({ status: 'queued', runAfter: new Date(), lockedBy: null, lockedUntil: null })
    .where(and(eq(veilleJobs.id, id), eq(veilleJobs.status, 'paused')))
    .returning({ id: veilleJobs.id });
  if (r.length) runAfterResponse(id);
  refresh(...PATHS);
  return r.length ? { ok: true, message: 'Tâche reprise.' } : { ok: false, message: 'Tâche non suspendue.' };
}

export async function cancelJobAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:run');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const r = await db
    .update(veilleJobs)
    .set({ status: 'cancelled', finishedAt: new Date() })
    .where(and(eq(veilleJobs.id, id), inArray(veilleJobs.status, ['queued', 'running', 'paused'])))
    .returning({ id: veilleJobs.id });
  refresh(...PATHS);
  return r.length ? { ok: true, message: 'Tâche annulée.' } : { ok: false, message: 'Tâche déjà terminée.' };
}

/** Relance une tâche en échec ou annulée, en reprenant sa progression enregistrée. */
export async function retryJobAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:run');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  try {
    const r = await db
      .update(veilleJobs)
      .set({ status: 'queued', attempts: 0, error: null, runAfter: new Date(), finishedAt: null, lockedBy: null, lockedUntil: null })
      .where(and(eq(veilleJobs.id, id), inArray(veilleJobs.status, ['failed', 'cancelled'])))
      .returning({ id: veilleJobs.id });
    if (r.length) runAfterResponse(id);
    refresh(...PATHS);
    return r.length ? { ok: true, message: 'Tâche relancée.' } : { ok: false, message: 'Seules les tâches en échec ou annulées peuvent être relancées.' };
  } catch {
    return { ok: false, message: 'Une autre tâche est déjà active pour la même campagne.' };
  }
}

/** Exécute une tranche de la file (toutes tâches dues) depuis le back-office. */
export async function runQueueNowAction(): Promise<ActionResult> {
  const g = await guard('veille:run');
  if ('error' in g) return g.error;
  runAfterResponse();
  refresh(...PATHS);
  return { ok: true, message: 'Traitement de la file lancé en arrière-plan.' };
}
