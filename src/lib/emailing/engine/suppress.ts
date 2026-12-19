/**
 * Exclusion d'une adresse : liste d'exclusion globale, statut du contact et annulation des
 * envois encore en attente. Utilisée par la désinscription, les webhooks et l'administration.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { mailContacts, mailMessages, mailSuppressions } from '@/lib/db/schema';
import type { Exec } from './db';

const CONTACT_STATUS_FOR: Record<string, string> = { unsubscribed: 'unsubscribed', bounced: 'bounced', complained: 'complained', opposition: 'unsubscribed', provider: 'bounced', manual: 'excluded' };

export async function suppressEmail(
  db: Exec,
  opts: { email: string; reason: 'unsubscribed' | 'bounced' | 'complained' | 'opposition' | 'provider' | 'manual'; source: string; note?: string; contactId?: string | null; userId?: string | null; now?: Date },
): Promise<{ created: boolean; cancelled: number }> {
  const email = opts.email.trim().toLowerCase();
  const now = opts.now ?? new Date();
  const inserted = await db
    .insert(mailSuppressions)
    .values({ emailNormalized: email, reason: opts.reason, source: opts.source.slice(0, 200), note: (opts.note ?? '').slice(0, 1000), contactId: opts.contactId ?? null, createdById: opts.userId ?? null })
    .onConflictDoNothing()
    .returning({ id: mailSuppressions.id });
  const status = CONTACT_STATUS_FOR[opts.reason] ?? 'excluded';
  const isOptOut = opts.reason === 'unsubscribed' || opts.reason === 'opposition';
  await db
    .update(mailContacts)
    .set({
      // Un statut plus « fort » (plainte, rejet) n'est pas remplacé par une exclusion manuelle.
      status: sql`case when ${mailContacts.status} in ('complained','bounced','unsubscribed') and ${status}::text = 'excluded' then ${mailContacts.status} else ${status}::text end`,
      ...(isOptOut ? { unsubscribedAt: sql`coalesce(${mailContacts.unsubscribedAt}, ${now.toISOString()}::timestamptz)`, consentStatus: 'refused' } : {}),
      updatedAt: now,
    })
    .where(eq(mailContacts.emailNormalized, email));
  const cancelled = await db
    .update(mailMessages)
    .set({ status: isOptOut ? 'unsubscribed' : 'cancelled', lastError: `Exclusion : ${opts.reason}`, updatedAt: now })
    .where(and(eq(mailMessages.toEmailNormalized, email), inArray(mailMessages.status, ['pending'])))
    .returning({ id: mailMessages.id });
  return { created: inserted.length > 0, cancelled: cancelled.length };
}

export async function suppressedSet(db: Exec, emails: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const list = [...new Set(emails.filter(Boolean))];
  for (let i = 0; i < list.length; i += 1000) {
    const rows = await db.select({ e: mailSuppressions.emailNormalized }).from(mailSuppressions).where(inArray(mailSuppressions.emailNormalized, list.slice(i, i + 1000)));
    rows.forEach((r) => out.add(r.e));
  }
  return out;
}
