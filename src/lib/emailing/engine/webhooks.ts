/**
 * Événements des fournisseurs. Chaque événement est enregistré une seule fois (clé unique
 * fournisseur + identifiant d'événement) ; un événement reçu en double n'a aucun effet.
 * Un rejet définitif ou une plainte exclut l'adresse de tout envoi futur.
 */
import { and, eq } from 'drizzle-orm';
import { mailEvents, mailMessages } from '@/lib/db/schema';
import { nextMessageStatus } from '../config';
import type { NormalizedEvent } from '../providers/types';
import type { Exec } from './db';
import { suppressEmail } from './suppress';

const STATUS_FOR: Record<string, string | null> = { sent: 'accepted', delivered: 'delivered', delayed: 'delayed', bounced: 'bounced', complained: 'complained', failed: 'failed', suppressed: 'failed', opened: null, clicked: null, other: null };

export async function processWebhookEvent(db: Exec, providerKey: string, ev: NormalizedEvent, opts: { trackEngagement: boolean; now?: Date }): Promise<'duplicate' | 'processed' | 'ignored'> {
  const now = opts.now ?? new Date();
  // Ouvertures et clics : rien n'est conservé tant que le suivi n'est pas activé.
  if ((ev.type === 'opened' || ev.type === 'clicked') && !opts.trackEngagement) return 'ignored';
  const [message] = ev.providerMessageId
    ? await db
        .select()
        .from(mailMessages)
        .where(and(eq(mailMessages.providerKey, providerKey), eq(mailMessages.providerMessageId, ev.providerMessageId)))
    : [];
  const inserted = await db
    .insert(mailEvents)
    .values({ providerKey, eventId: ev.eventId, type: ev.rawType.slice(0, 60), messageId: message?.id ?? null, providerMessageId: ev.providerMessageId, data: { detail: ev.detail, permanent: ev.permanent }, occurredAt: ev.occurredAt })
    .onConflictDoNothing()
    .returning({ id: mailEvents.id });
  if (!inserted.length) return 'duplicate';
  if (!message) return 'ignored';
  const target = STATUS_FOR[ev.type];
  if (target) {
    const next = ev.type === 'bounced' && !ev.permanent ? nextMessageStatus(message.status, 'delayed') : nextMessageStatus(message.status, target);
    if (next !== message.status) {
      await db
        .update(mailMessages)
        .set({ status: next as typeof message.status, ...(next === 'delivered' ? { deliveredAt: ev.occurredAt ?? now } : {}), ...(ev.detail && ['bounced', 'failed', 'complained'].includes(next) ? { lastError: ev.detail } : {}), updatedAt: now })
        .where(eq(mailMessages.id, message.id));
    }
  }
  if ((ev.type === 'bounced' && ev.permanent) || ev.type === 'complained' || ev.type === 'suppressed') {
    await suppressEmail(db, {
      email: message.toEmailNormalized,
      reason: ev.type === 'complained' ? 'complained' : ev.type === 'suppressed' ? 'provider' : 'bounced',
      source: `Webhook ${providerKey} (${ev.rawType})`,
      note: ev.detail,
      contactId: message.contactId,
      now,
    });
  }
  return 'processed';
}
