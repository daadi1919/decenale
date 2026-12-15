import 'server-only';
import { rateLimit } from '@/lib/security/rate-limit';
/**
 * Transfert vers un conseiller et actions des collaborateurs. Toutes les transitions sont
 * conditionnelles en base (état attendu, numéro de transfert, collaborateur affecté) : un double
 * clic, deux collaborateurs simultanés ou une nouvelle tentative ne peuvent ni dupliquer une
 * prise en charge ni envoyer deux fois la même notification.
 */
import { and, desc, eq, inArray, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatAgents, chatAssignments, chatConversations, chatMessages, clientAccounts, users, type ChatConversation } from '@/lib/db/schema';
import { sendEmail } from '@/lib/notifications';
import { getSettings } from '@/lib/content/queries';
import { siteBaseUrl } from '@/lib/espace-client/server';
import { notifyClient } from '@/lib/espace-client/notify';
import type { SessionUser } from '@/lib/auth/session';
import { canChat, handoffLabel, HUMAN_STATES, isOpenAt, priorityInfo, higherPriority, TRANSITIONS, type ConversationState, type HandoffReason, type Priority } from './config';
import { selectAssignee, type AgentCandidate } from './assign';
import { anonymize, plain, renderAnswer } from './text';
import { chatEvent, getChatSettings, hasChat } from './server';

export type ActionOutcome = { ok: true; message?: string } | { ok: false; message: string };

/** États depuis lesquels on peut atteindre « to ». */
export function statesTo(to: ConversationState): ConversationState[] {
  return (Object.keys(TRANSITIONS) as ConversationState[]).filter((s) => TRANSITIONS[s].includes(to));
}

/** Transition contrôlée : n'aboutit que si l'état actuel l'autorise (et selon la condition supplémentaire). */
export async function transition(
  convId: string,
  to: ConversationState,
  patch: Partial<typeof chatConversations.$inferInsert>,
  opts: { userId?: string | null; extra?: SQL; event?: string; data?: Record<string, unknown> } = {},
): Promise<ChatConversation | null> {
  const [before] = await db.select({ state: chatConversations.state }).from(chatConversations).where(eq(chatConversations.id, convId));
  if (!before) return null;
  const [row] = await db
    .update(chatConversations)
    .set({ ...patch, state: to, updatedAt: new Date() })
    .where(and(eq(chatConversations.id, convId), inArray(chatConversations.state, statesTo(to)), opts.extra))
    .returning();
  if (row) await chatEvent(opts.event ?? 'state_changed', { conversationId: convId, userId: opts.userId, from: before.state, to, data: opts.data });
  return row ?? null;
}

export async function postMessage(conv: { id: string }, m: Omit<typeof chatMessages.$inferInsert, 'conversationId'>) {
  const [row] = await db.insert(chatMessages).values({ ...m, conversationId: conv.id, body: plain(m.body, 8000) }).returning();
  const counter = m.author === 'bot' ? { botMessages: sql`${chatConversations.botMessages} + 1` } : m.author === 'staff' && m.visibility !== 'internal' ? { staffMessages: sql`${chatConversations.staffMessages} + 1` } : {};
  await db
    .update(chatConversations)
    .set({ lastMessageAt: new Date(), ...counter })
    .where(eq(chatConversations.id, conv.id));
  return row!;
}

export async function agentName(userId: string): Promise<string> {
  const [r] = await db.select({ name: users.name, display: chatAgents.displayName }).from(users).leftJoin(chatAgents, eq(chatAgents.userId, users.id)).where(eq(users.id, userId));
  return r?.display || r?.name || 'Un conseiller';
}

/** Collaborateurs habilités (droit « chat:handle »), avec disponibilité et charge. */
export async function loadCandidates(): Promise<(AgentCandidate & { email: string; receivesEmails: boolean })[]> {
  const settings = await getChatSettings();
  const rows = await db.select({ u: users, a: chatAgents }).from(users).leftJoin(chatAgents, eq(chatAgents.userId, users.id)).where(eq(users.active, true));
  const loads = await db
    .select({ userId: chatConversations.assignedToId, n: sql<number>`count(*)::int` })
    .from(chatConversations)
    .where(inArray(chatConversations.state, ['assigned', 'human_active', 'waiting_customer', 'waiting_provider']))
    .groupBy(chatConversations.assignedToId);
  const load = new Map(loads.map((l) => [l.userId, l.n]));
  const open = isOpenAt(settings.hours, new Date());
  return rows.map(({ u, a }) => ({
    userId: u.id,
    name: a?.displayName || u.name,
    email: u.email,
    eligible: canChat(u.role, 'chat:handle', settings.rolePermissions),
    available: open && (a?.available ?? true),
    load: load.get(u.id) ?? 0,
    maxActive: a?.maxActive ?? 0,
    specialties: a?.specialties ?? [],
    lastAssignedAt: a?.lastAssignedAt?.getTime() ?? null,
    receivesEmails: a?.receivesEmails ?? true,
  }));
}

async function recordAssignment(convId: string, kind: string, toUserId: string | null, fromUserId: string | null, byUserId: string | null, reason?: string) {
  await db.insert(chatAssignments).values({ conversationId: convId, kind, toUserId, fromUserId, byUserId, reason: reason ?? null });
  if (toUserId)
    await db
      .insert(chatAgents)
      .values({ userId: toUserId, lastAssignedAt: new Date() })
      .onConflictDoUpdate({ target: chatAgents.userId, set: { lastAssignedAt: new Date() } });
}

/* ───────────── Demande d'intervention humaine ───────────── */

export async function requestHuman(convId: string, reason: HandoffReason, opts: { note?: string | null; priority?: Priority | null; userId?: string | null; silent?: boolean } = {}): Promise<ChatConversation | null> {
  const settings = await getChatSettings();
  const [current] = await db.select().from(chatConversations).where(eq(chatConversations.id, convId));
  if (!current || HUMAN_STATES.includes(current.state as ConversationState) || current.state === 'closed' || current.state === 'archived') return current ?? null;
  const priority = higherPriority(current.priority as Priority, opts.priority ?? (reason === 'complaint' ? settings.handoff.complaintPriority : 'normal'));
  const conv = await transition(
    convId,
    'waiting_assignment',
    { handoffSeq: sql`${chatConversations.handoffSeq} + 1` as unknown as number, handoffReason: reason, handoffNote: opts.note ?? null, handoffAt: new Date(), priority, assignedToId: null, assignedAt: null },
    { userId: opts.userId, event: 'handoff', data: { reason, note: opts.note ?? null }, extra: sql`${chatConversations.state} not in ('human_requested','waiting_assignment','assigned','human_active','waiting_customer','waiting_provider')` },
  );
  if (!conv) return null;

  if (!opts.silent) {
    const open = isOpenAt(settings.hours, new Date());
    const lines = [settings.handoff.queueMessage, open ? '' : settings.handoff.outOfHoursMessage].filter(Boolean);
    const askContact = conv.channel === 'public' && !conv.visitorEmail;
    await postMessage(conv, {
      author: 'system',
      kind: 'handoff',
      body: lines.join('\n\n'),
      payload: askContact ? { input: { type: 'contact', required: false }, contactPrompt: 'Pour être prévenu par e-mail de la réponse, vous pouvez laisser vos coordonnées (facultatif).' } : {},
    });
  }

  let assigned: ChatConversation | null = null;
  if (settings.assignment.mode === 'auto') {
    let referentId: string | null = null;
    if (conv.clientId) {
      const [r] = await db.select({ ref: clientAccounts.referentUserId }).from(clientAccounts).where(eq(clientAccounts.id, conv.clientId));
      referentId = r?.ref ?? null;
    }
    const pick = selectAssignee(await loadCandidates(), { category: conv.lastCategory, referentId, preferReferent: settings.assignment.preferReferent, rules: settings.assignment.rules });
    if (pick) {
      assigned = await transition(conv.id, 'assigned', { assignedToId: pick.userId, assignedAt: new Date() }, { event: 'assigned', data: { auto: true, why: pick.why, userId: pick.userId }, extra: and(eq(chatConversations.handoffSeq, conv.handoffSeq), isNull(chatConversations.assignedToId)) });
      if (assigned) await recordAssignment(conv.id, 'auto', pick.userId, null, null, pick.why);
    }
  }
  await notifyStaff(assigned ?? conv);
  return assigned ?? conv;
}

/** Envoie l'e-mail « intervention humaine requise » une seule fois par transfert. */
export async function notifyStaff(conv: ChatConversation, opts: { escalation?: boolean } = {}) {
  const settings = await getChatSettings();
  const seqCol = opts.escalation ? chatConversations.escalatedSeq : chatConversations.notifiedSeq;
  const [claimed] = await db
    .update(chatConversations)
    .set(opts.escalation ? { escalatedSeq: conv.handoffSeq } : { notifiedSeq: conv.handoffSeq })
    .where(and(eq(chatConversations.id, conv.id), lt(seqCol, conv.handoffSeq)))
    .returning({ id: chatConversations.id });
  if (!claimed) return { sent: 0, skipped: true };

  const candidates = await loadCandidates();
  let recipients: string[];
  if (opts.escalation) recipients = settings.assignment.escalationEmails.length ? settings.assignment.escalationEmails : candidates.filter((c) => c.eligible && c.receivesEmails).map((c) => c.email);
  else if (conv.assignedToId) {
    const a = candidates.find((c) => c.userId === conv.assignedToId);
    recipients = a && a.receivesEmails ? [a.email] : [];
  } else recipients = [...candidates.filter((c) => c.eligible && c.receivesEmails).map((c) => c.email), ...settings.assignment.fallbackEmails];
  recipients = [...new Set(recipients)].slice(0, 20);
  if (!recipients.length) {
    await chatEvent('notification_skipped', { conversationId: conv.id, data: { reason: 'Aucun destinataire' } });
    return { sent: 0 };
  }
  // Anti-abus : au plus 5 e-mails de transfert par heure pour une même adresse (empreinte) du site public.
  if (!opts.escalation && conv.channel === 'public' && conv.ipHash && !(await rateLimit(`chat-notify:${conv.ipHash}`, 5, 3600))) {
    await chatEvent('notification_rate_limited', { conversationId: conv.id, data: { reason: 'Trop de transferts depuis la même adresse' } });
    return { sent: 0, limited: true };
  }
  if (!process.env.RESEND_API_KEY || !process.env.NOTIFY_FROM_EMAIL) {
    await chatEvent('notification_not_configured', { conversationId: conv.id, data: { recipients: recipients.length } });
    return { sent: 0, notConfigured: true };
  }
  const { subject, text } = await staffEmail(conv, opts.escalation ?? false);
  const ok = await sendEmail(recipients, subject, text);
  await chatEvent(ok ? 'notification_sent' : 'notification_failed', { conversationId: conv.id, data: { recipients: recipients.length, escalation: Boolean(opts.escalation) } });
  return { sent: ok ? recipients.length : 0 };
}

async function staffEmail(conv: ChatConversation, escalation: boolean) {
  const settings = await getChatSettings();
  const site = await getSettings();
  const link = `${siteBaseUrl()}/admin/assistance/conversations/${conv.id}`;
  let who = 'Visiteur du site (non authentifié)';
  let names: string[] = [];
  if (conv.clientId) {
    const [c] = await db.select({ f: clientAccounts.firstName, l: clientAccounts.lastName, e: clientAccounts.email }).from(clientAccounts).where(eq(clientAccounts.id, conv.clientId));
    who = `Client de l’espace client : ${[c?.f, c?.l].filter(Boolean).join(' ') || c?.e || ''}`;
    names = [c?.f, c?.l].filter((x): x is string => Boolean(x));
  } else if (conv.visitorName) {
    who = `Visiteur : ${conv.visitorName}`;
    names = [conv.visitorName];
  }
  const lines = [
    escalation ? 'Une conversation attend toujours une prise en charge au-delà du délai cible.' : 'Une conversation de l’assistance nécessite l’intervention d’un conseiller.',
    '',
    `Référence : ${conv.reference}`,
    who,
    `Objet : ${conv.subject || 'Non précisé'}`,
    `Motif du transfert : ${handoffLabel(conv.handoffReason)}${conv.handoffNote ? ` (${conv.handoffNote})` : ''}`,
    `Priorité : ${priorityInfo(conv.priority).label}`,
    `Date : ${(conv.handoffAt ?? new Date()).toLocaleString('fr-FR', { timeZone: settings.hours.timezone })}`,
  ];
  if (settings.assignment.emailHistory !== 'none') {
    const msgs = await db
      .select({ author: chatMessages.author, body: chatMessages.body, kind: chatMessages.kind })
      .from(chatMessages)
      .where(and(eq(chatMessages.conversationId, conv.id), eq(chatMessages.visibility, 'public')))
      .orderBy(desc(chatMessages.createdAt))
      .limit(settings.assignment.emailHistory === 'full' ? 30 : settings.assignment.emailHistoryMessages);
    lines.push('', 'Historique (expurgé des données sensibles) :');
    for (const m of msgs.reverse()) {
      const who2 = m.author === 'bot' ? 'Assistant' : m.author === 'staff' ? 'Conseiller' : m.author === 'system' ? 'Système' : 'Client';
      lines.push(`— ${who2} : ${anonymize(m.body, { names }).replace(/\s+/g, ' ').slice(0, 400)}`);
    }
  }
  lines.push('', `Reprendre la conversation (connexion requise) : ${link}`, '', 'Les pièces jointes et l’historique complet restent consultables uniquement dans l’administration.');
  // Objet imposé par le cahier des charges (une relance est signalée en fin d'objet).
  const subject = `[Assistance client] Intervention humaine requise – Conversation #${conv.reference}${escalation ? ' (relance)' : ''}`;
  return { subject, text: lines.join('\n') };
}

/* ───────────── Actions des collaborateurs ───────────── */

async function loadConv(convId: string) {
  const [c] = await db.select().from(chatConversations).where(eq(chatConversations.id, convId));
  return c ?? null;
}

/** Prise en charge : exclusive. Un collaborateur ne peut pas reprendre la conversation d'un autre sans réaffectation explicite. */
export async function takeOver(convId: string, user: SessionUser): Promise<ActionOutcome> {
  const conv = await loadConv(convId);
  if (!conv) return { ok: false, message: 'Conversation introuvable.' };
  if (conv.state === 'closed' || conv.state === 'archived') return { ok: false, message: 'Conversation clôturée.' };
  if (conv.assignedToId && conv.assignedToId !== user.id && HUMAN_STATES.includes(conv.state as ConversationState)) {
    return { ok: false, message: `Conversation déjà prise en charge par ${await agentName(conv.assignedToId)}. Utilisez « Réaffecter » pour la reprendre en coordination.` };
  }
  const wasBot = !HUMAN_STATES.includes(conv.state as ConversationState);
  const patch: Partial<typeof chatConversations.$inferInsert> = { assignedToId: user.id, assignedAt: conv.assignedToId === user.id ? conv.assignedAt : new Date() };
  if (wasBot) Object.assign(patch, { handoffSeq: conv.handoffSeq + 1, notifiedSeq: conv.handoffSeq + 1, handoffReason: 'staff', handoffAt: new Date() });
  const row = await transition(convId, 'human_active', patch, {
    userId: user.id,
    event: 'taken_over',
    extra: or(isNull(chatConversations.assignedToId), eq(chatConversations.assignedToId, user.id), sql`${chatConversations.state} not in ('assigned','human_active','waiting_customer','waiting_provider')`),
  });
  if (!row) return { ok: false, message: 'La conversation vient d’être prise en charge par un autre collaborateur.' };
  if (conv.assignedToId !== user.id) await recordAssignment(convId, 'take', user.id, conv.assignedToId, user.id);
  if (conv.state !== 'human_active' || conv.assignedToId !== user.id) {
    const settings = await getChatSettings();
    await postMessage(row, { author: 'system', kind: 'system', body: renderAnswer(settings.handoff.takeoverMessage, { conseiller: await agentName(user.id) }) });
  }
  return { ok: true, message: 'Conversation prise en charge : l’assistant automatique est suspendu.' };
}

export async function reassign(convId: string, user: SessionUser, toUserId: string, reason: string): Promise<ActionOutcome> {
  const conv = await loadConv(convId);
  if (!conv) return { ok: false, message: 'Conversation introuvable.' };
  const mine = conv.assignedToId === user.id;
  if (!mine && conv.assignedToId && !(await hasChat(user, 'chat:supervise'))) return { ok: false, message: 'Seul le collaborateur affecté ou un superviseur peut réaffecter.' };
  const target = (await loadCandidates()).find((c) => c.userId === toUserId);
  if (!target || !target.eligible) return { ok: false, message: 'Collaborateur non habilité à prendre en charge les conversations.' };
  const row = await transition(
    convId,
    'assigned',
    { assignedToId: toUserId, assignedAt: new Date(), handoffSeq: conv.handoffSeq + 1, handoffReason: conv.handoffReason ?? 'staff', handoffNote: reason || conv.handoffNote },
    { userId: user.id, event: 'reassigned', data: { from: conv.assignedToId, to: toUserId, reason }, extra: eq(chatConversations.handoffSeq, conv.handoffSeq) },
  );
  if (!row) return { ok: false, message: 'La conversation a changé entre-temps : rechargez la page.' };
  await recordAssignment(convId, 'reassign', toUserId, conv.assignedToId, user.id, reason);
  await postMessage(row, { author: 'system', visibility: 'internal', kind: 'note', body: `Réaffectée à ${target.name} par ${await agentName(user.id)}${reason ? ` : ${reason}` : ''}.`, userId: user.id });
  await notifyStaff(row);
  return { ok: true, message: `Conversation réaffectée à ${target.name}.` };
}

export async function release(convId: string, user: SessionUser): Promise<ActionOutcome> {
  const conv = await loadConv(convId);
  if (!conv || conv.assignedToId !== user.id) return { ok: false, message: 'Seul le collaborateur affecté peut remettre la conversation en file d’attente.' };
  const row = await transition(convId, 'waiting_assignment', { assignedToId: null, assignedAt: null }, { userId: user.id, event: 'released', extra: eq(chatConversations.assignedToId, user.id) });
  if (!row) return { ok: false, message: 'Action impossible dans l’état actuel.' };
  await recordAssignment(convId, 'release', null, user.id, user.id);
  return { ok: true, message: 'Conversation remise en file d’attente.' };
}

async function assertAssignee(convId: string, user: SessionUser): Promise<ChatConversation | string> {
  const conv = await loadConv(convId);
  if (!conv) return 'Conversation introuvable.';
  if (conv.assignedToId !== user.id) return conv.assignedToId ? `Conversation prise en charge par ${await agentName(conv.assignedToId)}.` : 'Prenez d’abord la conversation en charge.';
  return conv;
}

/** Réponse d'un collaborateur dans la même conversation (le chatbot reste suspendu). */
export async function staffReply(convId: string, user: SessionUser, body: string, fileId?: string | null): Promise<ActionOutcome> {
  const conv = await assertAssignee(convId, user);
  if (typeof conv === 'string') return { ok: false, message: conv };
  if (!HUMAN_STATES.includes(conv.state as ConversationState)) return { ok: false, message: 'Prenez d’abord la conversation en charge.' };
  if (conv.state !== 'human_active') await transition(convId, 'human_active', {}, { userId: user.id, extra: eq(chatConversations.assignedToId, user.id) });
  const name = await agentName(user.id);
  await postMessage(conv, { author: 'staff', kind: fileId ? 'file' : 'text', body, userId: user.id, authorName: name, fileId: fileId ?? null, readByStaffAt: new Date() });
  if (!conv.firstHumanResponseAt) await db.update(chatConversations).set({ firstHumanResponseAt: new Date() }).where(and(eq(chatConversations.id, convId), isNull(chatConversations.firstHumanResponseAt)));
  await notifyCustomer(conv, body);
  return { ok: true };
}

/** Prévient le client qu'une réponse est disponible : notification de l'espace client, ou e-mail au visiteur qui l'a demandé. */
export async function notifyCustomer(conv: ChatConversation, body: string) {
  if (conv.clientId) {
    await notifyClient(conv.clientId, 'chat_reply', { reference: conv.reference }, { link: `/espace-client/assistance?c=${conv.id}` });
    return;
  }
  if (conv.visitorEmail && conv.contactConsentAt && process.env.RESEND_API_KEY && process.env.NOTIFY_FROM_EMAIL) {
    const site = await getSettings();
    const ok = await sendEmail(
      [conv.visitorEmail],
      `[${site.site.name || 'Assistance'}] Réponse à votre demande ${conv.reference}`,
      [`Bonjour${conv.visitorName ? ` ${conv.visitorName}` : ''},`, '', 'Un conseiller a répondu à votre demande :', '', body, '', `Vous pouvez poursuivre l’échange depuis la fenêtre de discussion du site (${siteBaseUrl()}), sur le même navigateur.`].join('\n'),
    );
    await chatEvent(ok ? 'visitor_notified' : 'visitor_notification_failed', { conversationId: conv.id });
  }
}

export async function addNote(convId: string, user: SessionUser, body: string): Promise<ActionOutcome> {
  const conv = await loadConv(convId);
  if (!conv) return { ok: false, message: 'Conversation introuvable.' };
  await db.insert(chatMessages).values({ conversationId: convId, author: 'staff', visibility: 'internal', kind: 'note', body: plain(body), userId: user.id, authorName: await agentName(user.id), readByStaffAt: new Date() });
  await chatEvent('note_added', { conversationId: convId, userId: user.id });
  return { ok: true, message: 'Note interne ajoutée (jamais visible par le client).' };
}

export async function setPriority(convId: string, user: SessionUser, priority: Priority): Promise<ActionOutcome> {
  const [row] = await db.update(chatConversations).set({ priority, updatedAt: new Date() }).where(eq(chatConversations.id, convId)).returning({ id: chatConversations.id });
  if (!row) return { ok: false, message: 'Conversation introuvable.' };
  await chatEvent('priority_changed', { conversationId: convId, userId: user.id, data: { priority } });
  return { ok: true, message: `Priorité : ${priorityInfo(priority).label}.` };
}

export async function setWaiting(convId: string, user: SessionUser, to: 'waiting_customer' | 'waiting_provider' | 'human_active'): Promise<ActionOutcome> {
  const conv = await assertAssignee(convId, user);
  if (typeof conv === 'string') return { ok: false, message: conv };
  const row = await transition(convId, to, {}, { userId: user.id, extra: eq(chatConversations.assignedToId, user.id) });
  return row ? { ok: true, message: 'État mis à jour.' } : { ok: false, message: 'Action impossible dans l’état actuel.' };
}

export async function resolve(convId: string, user: SessionUser | null, by: 'staff' | 'client' | 'bot' = 'staff'): Promise<ActionOutcome> {
  const conv = await loadConv(convId);
  if (!conv) return { ok: false, message: 'Conversation introuvable.' };
  if (user && conv.assignedToId && conv.assignedToId !== user.id && !(await hasChat(user, 'chat:supervise'))) return { ok: false, message: 'Seul le collaborateur affecté ou un superviseur peut clôturer.' };
  const row = await transition(convId, 'resolved', { resolvedAt: new Date(), resolvedBy: by, context: { ...(conv.context ?? {}), pending: null, scenario: null } }, { userId: user?.id ?? null, event: 'resolved', data: { by } });
  if (!row) return { ok: false, message: 'Action impossible dans l’état actuel.' };
  const settings = await getChatSettings();
  await postMessage(row, {
    author: 'system',
    kind: 'system',
    body: 'Cette conversation est marquée comme résolue. Vous pouvez encore écrire ici si besoin.',
    payload: settings.conversation.askSatisfaction && row.satisfaction === null ? { satisfaction: true } : {},
  });
  return { ok: true, message: 'Conversation résolue.' };
}

/** Clôture définitive (le client ne peut plus écrire ; seul un collaborateur peut la rouvrir). */
export async function closeConversation(convId: string, user: SessionUser): Promise<ActionOutcome> {
  const conv = await loadConv(convId);
  if (!conv) return { ok: false, message: 'Conversation introuvable.' };
  if (conv.assignedToId && conv.assignedToId !== user.id && !(await hasChat(user, 'chat:supervise'))) return { ok: false, message: 'Seul le collaborateur affecté ou un superviseur peut clôturer.' };
  const row = await transition(convId, 'closed', { closedAt: new Date(), resolvedAt: conv.resolvedAt ?? new Date(), resolvedBy: conv.resolvedBy ?? 'staff', context: { ...(conv.context ?? {}), pending: null, scenario: null } }, { userId: user.id, event: 'closed' });
  if (!row) return { ok: false, message: 'Action impossible dans l’état actuel.' };
  await postMessage(row, { author: 'system', kind: 'system', body: 'Cette conversation est clôturée. Pour une nouvelle demande, ouvrez une nouvelle conversation.' });
  return { ok: true, message: 'Conversation clôturée.' };
}

/** Réouverture par un collaborateur, qui la prend en charge (le chatbot reste suspendu). */
export async function reopenConversation(convId: string, user: SessionUser): Promise<ActionOutcome> {
  const conv = await loadConv(convId);
  if (!conv) return { ok: false, message: 'Conversation introuvable.' };
  if (conv.state !== 'resolved' && conv.state !== 'closed') return { ok: false, message: 'La conversation est déjà ouverte.' };
  const row = await transition(
    convId,
    'human_active',
    { assignedToId: user.id, assignedAt: new Date(), resolvedAt: null, resolvedBy: null, closedAt: null, handoffSeq: conv.handoffSeq + 1, notifiedSeq: conv.handoffSeq + 1, handoffReason: 'staff', handoffAt: new Date() },
    { userId: user.id, event: 'reopened', data: { by: 'staff', from: conv.state } },
  );
  if (!row) return { ok: false, message: 'Action impossible dans l’état actuel.' };
  if (conv.assignedToId !== user.id) await recordAssignment(convId, 'take', user.id, conv.assignedToId, user.id);
  await postMessage(row, { author: 'system', kind: 'system', body: `La conversation est rouverte par ${await agentName(user.id)}.` });
  return { ok: true, message: 'Conversation rouverte et prise en charge.' };
}

/** Rend la main à l'assistant automatique. */
export async function reactivateBot(convId: string, user: SessionUser): Promise<ActionOutcome> {
  const conv = await loadConv(convId);
  if (!conv) return { ok: false, message: 'Conversation introuvable.' };
  if (conv.assignedToId && conv.assignedToId !== user.id && !(await hasChat(user, 'chat:supervise'))) return { ok: false, message: 'Seul le collaborateur affecté ou un superviseur peut réactiver l’assistant.' };
  const row = await transition(convId, 'bot_active', { assignedToId: null, assignedAt: null, clarifyCount: 0, failCount: 0, context: { ...(conv.context ?? {}), pending: null } }, { userId: user.id, event: 'bot_reactivated' });
  if (!row) return { ok: false, message: 'Action impossible dans l’état actuel.' };
  await postMessage(row, { author: 'system', kind: 'system', body: 'L’assistant automatique reprend la conversation. Vous pouvez à tout moment redemander un conseiller.' });
  return { ok: true, message: 'Assistant automatique réactivé.' };
}

export { HUMAN_STATES };
