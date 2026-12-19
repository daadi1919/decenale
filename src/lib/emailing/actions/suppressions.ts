'use server';

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { mailContacts, mailSuppressions } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { SUPPRESSION_REASONS } from '../config';
import { normalizeEmail, isValidEmail } from '../text';
import { suppressEmail } from '../engine/suppress';
import { mailAuditLog } from '../server';
import { guard, refresh, str, uuid } from './common';

export async function addSuppressionAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:suppressions');
  if ('error' in g) return g.error;
  const reason = str(fd, 'reason') || 'manual';
  if (!SUPPRESSION_REASONS.some((r) => r.value === reason)) return { ok: false, message: 'Motif invalide.' };
  const emails = str(fd, 'emails')
    .split(/[\s,;]+/)
    .map((e) => normalizeEmail(e))
    .filter((e): e is string => !!e);
  const valid = [...new Set(emails.filter((e) => isValidEmail(e)))].slice(0, 5000);
  if (!valid.length) return { ok: false, message: 'Aucune adresse valide.' };
  for (const email of valid) await suppressEmail(db, { email, reason: reason as Parameters<typeof suppressEmail>[1]['reason'], source: 'Ajout manuel', note: str(fd, 'note').slice(0, 1000), userId: g.user.id });
  await mailAuditLog('suppressions.add', g.user.id, null, { count: valid.length, reason });
  refresh('/admin/emailing/exclusions', '/admin/emailing/contacts');
  return { ok: true, message: `${valid.length} adresse(s) exclue(s). Les envois en attente vers ces adresses sont annulés.` };
}

/** Retrait d'une exclusion : justification obligatoire et tracée ; le contact reste à revalider. */
export async function removeSuppressionAction(id: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:suppressions');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const justification = str(fd, 'justification');
  if (justification.length < 10) return { ok: false, message: 'Une justification (10 caractères minimum) est obligatoire.' };
  const [row] = await db.select().from(mailSuppressions).where(eq(mailSuppressions.id, id));
  if (!row) return { ok: false, message: 'Exclusion introuvable.' };
  if (row.reason === 'complained' && !str(fd, 'confirmComplaint')) return { ok: false, message: 'Cette adresse a signalé un e-mail comme indésirable : cochez la confirmation spécifique.' };
  await db.delete(mailSuppressions).where(eq(mailSuppressions.id, id));
  // Le contact n'est pas réactivé automatiquement : il reste « exclu » jusqu'à un nouveau consentement.
  await db.update(mailContacts).set({ status: 'excluded', updatedAt: new Date() }).where(eq(mailContacts.emailNormalized, row.emailNormalized));
  await mailAuditLog('suppressions.remove', g.user.id, row.emailNormalized, { reason: row.reason, justification: justification.slice(0, 500) });
  refresh('/admin/emailing/exclusions');
  return { ok: true, message: 'Exclusion retirée. Le contact doit fournir un nouveau consentement avant tout envoi.' };
}
