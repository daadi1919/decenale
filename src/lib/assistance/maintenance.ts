import 'server-only';
/**
 * Traitements périodiques de l'assistance (planification toutes les 15 minutes) :
 * - escalade des demandes non prises en charge au-delà du délai cible (une seule fois par transfert) ;
 * - clôture automatique des conversations résolues ou inactives ;
 * - conservation : suppression des conversations de visiteurs et effacement du contenu des
 *   conversations clients au-delà de la durée réglée (les statistiques sont conservées).
 */
import { and, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatConversations, chatMessages } from '@/lib/db/schema';
import { getChatSettings, chatEvent } from './server';
import { notifyStaff } from './handoff';

export async function assistanceTick() {
  const settings = await getChatSettings();
  const now = Date.now();
  const report = { escalated: 0, closed: 0, purged: 0, anonymized: 0 };

  if (settings.assignment.targetMinutes > 0) {
    const limit = new Date(now - settings.assignment.targetMinutes * 60_000);
    const late = await db
      .select()
      .from(chatConversations)
      .where(
        and(
          inArray(chatConversations.state, ['human_requested', 'waiting_assignment', 'assigned']),
          isNull(chatConversations.firstHumanResponseAt),
          lt(chatConversations.handoffAt, limit),
          lt(chatConversations.escalatedSeq, chatConversations.handoffSeq),
        ),
      )
      .limit(50);
    for (const c of late) {
      const r = await notifyStaff(c, { escalation: true });
      if (!r.skipped) {
        report.escalated++;
        await chatEvent('escalated', { conversationId: c.id, data: { targetMinutes: settings.assignment.targetMinutes } });
      }
    }
  }

  const closeBefore = new Date(now - settings.conversation.autoCloseDays * 86_400_000);
  const closed = await db
    .update(chatConversations)
    .set({ state: 'closed', closedAt: new Date(), context: {}, updatedAt: new Date() })
    .where(
      and(
        lt(chatConversations.lastMessageAt, closeBefore),
        or(eq(chatConversations.state, 'resolved'), inArray(chatConversations.state, ['bot_active', 'clarification_required'])),
      ),
    )
    .returning({ id: chatConversations.id });
  report.closed = closed.length;
  for (const c of closed) await chatEvent('auto_closed', { conversationId: c.id, to: 'closed' });

  if (settings.conversation.retentionDays > 0) {
    const before = new Date(now - settings.conversation.retentionDays * 86_400_000);
    const purged = await db
      .delete(chatConversations)
      .where(and(eq(chatConversations.channel, 'public'), inArray(chatConversations.state, ['closed', 'archived']), lt(chatConversations.lastMessageAt, before)))
      .returning({ id: chatConversations.id });
    report.purged = purged.length;
    const old = await db
      .update(chatConversations)
      .set({ state: 'archived', subject: null, satisfactionComment: null, handoffNote: null, context: {}, ipHash: null, updatedAt: new Date() })
      .where(and(eq(chatConversations.channel, 'client'), eq(chatConversations.state, 'closed'), lt(chatConversations.lastMessageAt, before)))
      .returning({ id: chatConversations.id });
    if (old.length) {
      await db
        .update(chatMessages)
        .set({ body: '[contenu effacé – durée de conservation dépassée]', payload: sql`'{}'::jsonb` })
        .where(inArray(chatMessages.conversationId, old.map((o) => o.id)));
    }
    report.anonymized = old.length;
  }
  return report;
}
