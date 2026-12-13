import 'server-only';
import { and, eq, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { leadEvents, leads } from '@/lib/db/schema';
import { getSettings } from '@/lib/content/queries';
import { purgeExpiredRateLimits } from '@/lib/security/rate-limit';
import { anonymizedValues } from './service';

/**
 * Applique les durées de conservation (paramètres « Données personnelles ») :
 * - prospects sans suite : anonymisés N mois après le dernier échange ;
 * - spam : supprimé après N jours ;
 * - prospects « gagnés » : conservés (ils relèvent alors de la gestion client / du futur CRM).
 */
export async function applyRetention() {
  const { privacy } = await getSettings();
  const spam = await db
    .delete(leads)
    .where(and(eq(leads.status, 'spam'), lt(leads.createdAt, sql`now() - make_interval(days => ${privacy.spamRetentionDays})`)))
    .returning({ id: leads.id });

  const expired = await db
    .update(leads)
    .set(anonymizedValues())
    .where(
      and(
        isNull(leads.anonymizedAt),
        ne(leads.status, 'won'),
        lt(leads.lastActivityAt, sql`now() - make_interval(months => ${privacy.leadRetentionMonths})`),
      ),
    )
    .returning({ id: leads.id });
  if (expired.length) {
    await db.insert(leadEvents).values(expired.map((l) => ({ leadId: l.id, type: 'anonymized' as const, note: 'Durée de conservation atteinte' })));
    await db.delete(leadEvents).where(and(inArray(leadEvents.leadId, expired.map((l) => l.id)), eq(leadEvents.type, 'note')));
  }
  await purgeExpiredRateLimits();
  return { spamDeleted: spam.length, anonymized: expired.length };
}
