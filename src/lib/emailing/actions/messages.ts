'use server';

import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { mailMessages } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { releaseQuota } from '../engine/quota';
import { mailAuditLog } from '../server';
import { guard, ids, refresh, str } from './common';

/**
 * Messages à l'acceptation incertaine : après vérification humaine (tableau de bord du
 * fournisseur), les déclarer acceptés, échoués, ou les remettre en file avec une nouvelle clé.
 */
export async function resolveUncertainAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:send');
  if ('error' in g) return g.error;
  const selected = ids(fd);
  const op = str(fd, 'op');
  if (!selected.length) return { ok: false, message: 'Aucun message sélectionné.' };
  const rows = await db.select().from(mailMessages).where(and(inArray(mailMessages.id, selected), eq(mailMessages.status, 'uncertain')));
  const now = new Date();
  for (const m of rows) {
    if (op === 'accepted') await db.update(mailMessages).set({ status: 'accepted', sentAt: m.sentAt ?? now, processedAt: now, lastError: 'Acceptation confirmée manuellement', updatedAt: now }).where(eq(mailMessages.id, m.id));
    else if (op === 'failed') {
      await releaseQuota(db, m.quotaDay);
      await db.update(mailMessages).set({ status: 'failed', processedAt: now, quotaDay: null, lastError: 'Non reçu (vérification manuelle)', updatedAt: now }).where(eq(mailMessages.id, m.id));
    } else if (op === 'requeue') {
      // Nouvelle clé : l'administrateur a vérifié que le message n'a pas été envoyé.
      await releaseQuota(db, m.quotaDay);
      await db
        .update(mailMessages)
        .set({ status: 'pending', idempotencyKey: `${m.idempotencyKey.split('~')[0]}~${Date.now().toString(36)}`, subject: null, html: null, text: null, attempts: 0, firstAttemptAt: null, nextAttemptAt: null, quotaDay: null, lastError: 'Remis en file après vérification', updatedAt: now })
        .where(eq(mailMessages.id, m.id));
    } else return { ok: false, message: 'Action inconnue.' };
  }
  await mailAuditLog(`messages.uncertain.${op}`, g.user.id, null, { count: rows.length });
  refresh('/admin/emailing/historique');
  return { ok: true, message: `${rows.length} message(s) traité(s).` };
}
