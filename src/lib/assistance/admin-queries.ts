import 'server-only';
/** Lectures de l'administration de l'assistance (boîte de réception, compteurs, statistiques). */
import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatConversations, chatEvents, chatMessages, chatProposals, chatUnresolved, clientAccounts, clientFiles, users, chatKnowledge } from '@/lib/db/schema';
import { HUMAN_STATES, QUEUE_STATES } from './config';

/** Compteurs du menu : demandes en attente d'un conseiller et éléments à valider. */
export async function assistanceBadges(userId: string): Promise<Record<string, number>> {
  const [[queue], [mine], [proposals]] = await Promise.all([
    db.select({ n: count() }).from(chatConversations).where(inArray(chatConversations.state, QUEUE_STATES)),
    db
      .select({ n: count() })
      .from(chatConversations)
      .where(and(eq(chatConversations.assignedToId, userId), inArray(chatConversations.state, ['assigned', 'human_active']))),
    db.select({ n: count() }).from(chatProposals).where(eq(chatProposals.status, 'pending')),
  ]);
  return { 'chat-conversations': (queue?.n ?? 0) + (mine?.n ?? 0), 'chat-apprentissage': proposals?.n ?? 0 };
}

export const INBOX_TABS = [
  { value: 'file', label: 'File d’attente' },
  { value: 'mes', label: 'Mes conversations' },
  { value: 'humain', label: 'Prises en charge' },
  { value: 'bot', label: 'Avec l’assistant' },
  { value: 'resolues', label: 'Résolues et clôturées' },
  { value: 'toutes', label: 'Toutes' },
] as const;
export type InboxTab = (typeof INBOX_TABS)[number]['value'];
export const tabOf = (v: unknown, fallback: InboxTab = 'file'): InboxTab => (INBOX_TABS.some((t) => t.value === v) ? (v as InboxTab) : fallback);

export async function inbox(tab: InboxTab, userId: string, q = '', limit = 60) {
  const where: (SQL | undefined)[] = [];
  if (tab === 'file') where.push(inArray(chatConversations.state, [...QUEUE_STATES]));
  if (tab === 'mes') where.push(and(eq(chatConversations.assignedToId, userId), inArray(chatConversations.state, HUMAN_STATES)));
  if (tab === 'humain') where.push(inArray(chatConversations.state, ['assigned', 'human_active', 'waiting_customer', 'waiting_provider']));
  if (tab === 'bot') where.push(inArray(chatConversations.state, ['bot_active', 'clarification_required']));
  if (tab === 'resolues') where.push(inArray(chatConversations.state, ['resolved', 'closed', 'archived']));
  const term = q.trim().slice(0, 80);
  if (term) {
    const like = `%${term.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    where.push(or(ilike(chatConversations.reference, like), ilike(chatConversations.subject, like), ilike(chatConversations.visitorName, like), ilike(clientAccounts.email, like), ilike(clientAccounts.lastName, like)));
  }
  return db
    .select({
      c: chatConversations,
      clientName: sql<string | null>`nullif(trim(concat_ws(' ', ${clientAccounts.firstName}, ${clientAccounts.lastName})), '')`,
      clientEmail: clientAccounts.email,
      agent: users.name,
      unread: sql<number>`(select count(*)::int from chat_messages m where m.conversation_id = ${chatConversations.id} and m.author in ('client','visitor') and m.read_by_staff_at is null)`,
      last: sql<string | null>`(select m.body from chat_messages m where m.conversation_id = ${chatConversations.id} and m.visibility = 'public' order by m.created_at desc limit 1)`,
    })
    .from(chatConversations)
    .leftJoin(clientAccounts, eq(clientAccounts.id, chatConversations.clientId))
    .leftJoin(users, eq(users.id, chatConversations.assignedToId))
    .where(and(...where))
    .orderBy(
      tab === 'file' ? sql`case ${chatConversations.priority} when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end` : desc(chatConversations.lastMessageAt),
      tab === 'file' ? asc(chatConversations.handoffAt) : desc(chatConversations.lastMessageAt),
    )
    .limit(limit);
}

export async function inboxCounts(userId: string) {
  const rows = await db.select({ state: chatConversations.state, assigned: chatConversations.assignedToId, n: count() }).from(chatConversations).groupBy(chatConversations.state, chatConversations.assignedToId);
  const sum = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).reduce((a, r) => a + r.n, 0);
  return {
    file: sum((r) => QUEUE_STATES.includes(r.state)),
    mes: sum((r) => r.assigned === userId && HUMAN_STATES.includes(r.state)),
    humain: sum((r) => ['assigned', 'human_active', 'waiting_customer', 'waiting_provider'].includes(r.state)),
    bot: sum((r) => r.state === 'bot_active' || r.state === 'clarification_required'),
    resolues: sum((r) => ['resolved', 'closed', 'archived'].includes(r.state)),
    toutes: sum(() => true),
  } satisfies Record<InboxTab, number>;
}

export async function conversationDetail(id: string) {
  const [row] = await db
    .select({ c: chatConversations, client: clientAccounts })
    .from(chatConversations)
    .leftJoin(clientAccounts, eq(clientAccounts.id, chatConversations.clientId))
    .where(eq(chatConversations.id, id));
  if (!row) return null;
  const messages = await db
    .select({ m: chatMessages, file: { id: clientFiles.id, filename: clientFiles.filename, contentType: clientFiles.contentType } })
    .from(chatMessages)
    .leftJoin(clientFiles, eq(clientFiles.id, chatMessages.fileId))
    .where(eq(chatMessages.conversationId, id))
    .orderBy(asc(chatMessages.createdAt));
  const events = await db.select({ e: chatEvents, user: users.name }).from(chatEvents).leftJoin(users, eq(users.id, chatEvents.userId)).where(and(eq(chatEvents.conversationId, id), ne(chatEvents.type, 'client_request'))).orderBy(desc(chatEvents.createdAt)).limit(60);
  const history = row.c.clientId
    ? await db
        .select({ id: chatConversations.id, reference: chatConversations.reference, state: chatConversations.state, subject: chatConversations.subject, lastMessageAt: chatConversations.lastMessageAt })
        .from(chatConversations)
        .where(and(eq(chatConversations.clientId, row.c.clientId), ne(chatConversations.id, id)))
        .orderBy(desc(chatConversations.lastMessageAt))
        .limit(10)
    : [];
  return { ...row, messages, events, history };
}

export async function markReadByStaff(convId: string) {
  await db
    .update(chatMessages)
    .set({ readByStaffAt: new Date() })
    .where(and(eq(chatMessages.conversationId, convId), inArray(chatMessages.author, ['client', 'visitor']), isNull(chatMessages.readByStaffAt)));
}

/* ───────────── Statistiques ───────────── */

/**
 * Méthodes de calcul (période : conversations créées depuis `since`) :
 * - conversations « engagées » : au moins un message de l'utilisateur ;
 * - résolution automatique : engagées et jamais transférées (handoff_seq = 0) ;
 * - taux de transfert : engagées avec au moins un transfert ;
 * - délai de première réponse humaine : moyenne de (première réponse d'un conseiller − transfert) ;
 * - durée de résolution : moyenne de (résolution − création) des conversations résolues ;
 * - utilité des réponses : avis « utile » / avis exprimés sur les réponses automatiques ;
 * - satisfaction : moyenne des notes (1 à 5) laissées par les clients.
 */
export async function assistanceStats(days: number) {
  const since = new Date(Date.now() - days * 86_400_000);
  const inPeriod = gte(chatConversations.createdAt, since);
  const [base] = await db
    .select({
      total: count(),
      engaged: sql<number>`count(*) filter (where ${chatConversations.userMessages} > 0)::int`,
      auto: sql<number>`count(*) filter (where ${chatConversations.userMessages} > 0 and ${chatConversations.handoffSeq} = 0)::int`,
      handed: sql<number>`count(*) filter (where ${chatConversations.handoffSeq} > 0)::int`,
      publicN: sql<number>`count(*) filter (where ${chatConversations.channel} = 'public')::int`,
      clientN: sql<number>`count(*) filter (where ${chatConversations.channel} = 'client')::int`,
      firstResp: sql<number | null>`avg(extract(epoch from (${chatConversations.firstHumanResponseAt} - ${chatConversations.handoffAt})))`,
      resolution: sql<number | null>`avg(extract(epoch from (${chatConversations.resolvedAt} - ${chatConversations.createdAt})))`,
      satisfaction: sql<number | null>`avg(${chatConversations.satisfaction})`,
      satisfactionN: sql<number>`count(${chatConversations.satisfaction})::int`,
    })
    .from(chatConversations)
    .where(inPeriod);
  const [fb] = await db
    .select({ helpful: sql<number>`count(*) filter (where ${chatMessages.feedback} = 1)::int`, unhelpful: sql<number>`count(*) filter (where ${chatMessages.feedback} = -1)::int` })
    .from(chatMessages)
    .where(and(eq(chatMessages.author, 'bot'), isNotNull(chatMessages.feedback), gte(chatMessages.createdAt, since)));
  const reasons = await db
    .select({ reason: sql<string>`${chatEvents.data}->>'reason'`, n: count() })
    .from(chatEvents)
    .where(and(eq(chatEvents.type, 'handoff'), gte(chatEvents.createdAt, since)))
    .groupBy(sql`${chatEvents.data}->>'reason'`)
    .orderBy(desc(count()));
  const intents = await db
    .select({ intent: sql<string | null>`${chatEvents.data}->>'intentKey'`, knowledgeId: sql<string>`${chatEvents.data}->>'knowledgeId'`, n: count() })
    .from(chatEvents)
    .where(and(eq(chatEvents.type, 'answered'), gte(chatEvents.createdAt, since)))
    .groupBy(sql`${chatEvents.data}->>'intentKey'`, sql`${chatEvents.data}->>'knowledgeId'`)
    .orderBy(desc(count()))
    .limit(10);
  const titles = intents.length
    ? await db
        .select({ id: chatKnowledge.id, title: chatKnowledge.title })
        .from(chatKnowledge)
        .where(inArray(chatKnowledge.id, intents.map((i) => i.knowledgeId).filter((x) => /^[0-9a-f-]{36}$/.test(x))))
    : [];
  const agents = await db
    .select({ name: users.name, handled: count(), resolved: sql<number>`count(*) filter (where ${chatConversations.resolvedAt} is not null)::int` })
    .from(chatConversations)
    .innerJoin(users, eq(users.id, chatConversations.assignedToId))
    .where(inPeriod)
    .groupBy(users.name)
    .orderBy(desc(count()));
  const [unresolved] = await db.select({ n: count() }).from(chatUnresolved).where(eq(chatUnresolved.status, 'open'));
  const perDay = await db
    .select({ day: sql<string>`to_char(date_trunc('day', ${chatConversations.createdAt}), 'YYYY-MM-DD')`, n: count(), handed: sql<number>`count(*) filter (where ${chatConversations.handoffSeq} > 0)::int` })
    .from(chatConversations)
    .where(inPeriod)
    .groupBy(sql`date_trunc('day', ${chatConversations.createdAt})`)
    .orderBy(sql`date_trunc('day', ${chatConversations.createdAt})`);
  return {
    base: base!,
    feedback: fb!,
    reasons,
    intents: intents.map((i) => ({ ...i, title: titles.find((t) => t.id === i.knowledgeId)?.title ?? i.intent ?? 'Connaissance supprimée' })),
    agents,
    unresolved: unresolved?.n ?? 0,
    perDay,
  };
}

export const pct = (a: number, b: number) => (b > 0 ? `${Math.round((100 * a) / b)} %` : '—');
export function duration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(Number(seconds))) return '—';
  const s = Number(seconds);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`;
  if (s < 86400) return `${(s / 3600).toFixed(1).replace('.', ',')} h`;
  return `${(s / 86400).toFixed(1).replace('.', ',')} j`;
}
