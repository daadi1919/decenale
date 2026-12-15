import 'server-only';
/**
 * Apprentissage progressif.
 * Niveau 1 (automatique, borné) : statistiques, avis utiles / inutiles (un par message), ajustement
 * du classement limité par les réglages et calculé sur des conversations distinctes, formulations
 * confirmées par plusieurs conversations (ajout automatique facultatif, jamais pour une
 * connaissance sensible).
 * Niveau 2 (supervisé) : nouvelles connaissances, modifications de réponses, synonymes et
 * formulations soumis à validation ; les textes sont anonymisés avant toute réutilisation.
 * Aucune réponse n'est jamais créée ni modifiée sur la seule affirmation d'un utilisateur.
 */
import { and, eq, inArray, isNull, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatConversations, chatKnowledge, chatMessages, chatProposals, chatSynonyms, chatUnresolved, clientAccounts, type ChatKnowledge } from '@/lib/db/schema';
import type { SessionUser } from '@/lib/auth/session';
import { computeBoost, isSensitiveKind, KNOWLEDGE_KIND_VALUES } from './config';
import { normalize } from './nlu';
import { anonymize } from './text';
import { chatEvent, getChatSettings, hasChat } from './server';
import { invalidateKnowledgeIndex, recordRevision } from './knowledge';

export async function conversationNames(convId: string): Promise<string[]> {
  const [c] = await db
    .select({ clientId: chatConversations.clientId, visitorName: chatConversations.visitorName, f: clientAccounts.firstName, l: clientAccounts.lastName })
    .from(chatConversations)
    .leftJoin(clientAccounts, eq(clientAccounts.id, chatConversations.clientId))
    .where(eq(chatConversations.id, convId));
  return [c?.visitorName, c?.f, c?.l].filter((x): x is string => Boolean(x));
}

/** Question non comprise, ambiguë, sans réponse ou jugée insatisfaisante : regroupée par texte normalisé. */
export async function recordUnresolved(text: string, kind: 'not_understood' | 'ambiguous' | 'no_answer' | 'unhelpful', convId: string, best: { intentKey: string | null; score: number } | null) {
  const sample = anonymize(text, { names: await conversationNames(convId) }).slice(0, 500);
  const key = normalize(sample).slice(0, 300);
  if (!key) return;
  await db
    .insert(chatUnresolved)
    .values({ normalized: key, kind, sample, bestIntentKey: best?.intentKey ?? null, bestScore: best?.score ?? null, lastConversationId: convId })
    .onConflictDoUpdate({
      target: [chatUnresolved.normalized, chatUnresolved.kind],
      set: { occurrences: sql`${chatUnresolved.occurrences} + 1`, lastSeenAt: new Date(), lastConversationId: convId, bestIntentKey: best?.intentKey ?? null, bestScore: best?.score ?? null, status: sql`case when ${chatUnresolved.status} = 'ignored' then 'ignored' else 'open' end` },
    });
}

/** Avis du client sur une réponse automatique : un seul par message, sur sa propre conversation. */
/**
 * Auteur d'une conversation, pour l'apprentissage : compte client, sinon empreinte d'adresse, sinon jeton
 * visiteur. Plusieurs conversations ouvertes par une même personne ne comptent que pour une.
 */
const actorKey = sql<string>`coalesce(${chatConversations.clientId}::text, ${chatConversations.ipHash}, ${chatConversations.visitorTokenHash}, ${chatConversations.id}::text)`;

async function distinctActors(convIds: string[]): Promise<number> {
  if (!convIds.length) return 0;
  const [r] = await db.select({ n: sql<number>`count(distinct ${actorKey})::int` }).from(chatConversations).where(inArray(chatConversations.id, convIds));
  return r?.n ?? 0;
}

export async function recordFeedback(convId: string, messageId: string, helpful: boolean): Promise<{ ok: boolean; knowledgeId?: string | null; question?: string | null }> {
  const [m] = await db
    .update(chatMessages)
    .set({ feedback: helpful ? 1 : -1 })
    .where(and(eq(chatMessages.id, messageId), eq(chatMessages.conversationId, convId), eq(chatMessages.author, 'bot'), isNull(chatMessages.feedback)))
    .returning();
  if (!m) return { ok: false };
  const knowledgeId = typeof m.payload.knowledgeId === 'string' ? m.payload.knowledgeId : null;
  const question = typeof m.payload.question === 'string' ? m.payload.question : null;
  if (knowledgeId) {
    // Un seul avis compte par auteur et par connaissance, quel que soit le nombre de conversations ouvertes.
    const [me] = await db.select({ key: actorKey }).from(chatConversations).where(eq(chatConversations.id, convId));
    const [dup] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(chatMessages)
      .innerJoin(chatConversations, eq(chatMessages.conversationId, chatConversations.id))
      .where(and(sql`${actorKey} = ${me?.key ?? convId}`, sql`${chatMessages.payload}->>'knowledgeId' = ${knowledgeId}`, sql`${chatMessages.feedback} is not null`, sql`${chatMessages.id} <> ${messageId}`));
    if (!dup?.n) {
      const settings = await getChatSettings();
      const [k] = await db
        .update(chatKnowledge)
        .set(helpful ? { helpfulCount: sql`${chatKnowledge.helpfulCount} + 1` } : { unhelpfulCount: sql`${chatKnowledge.unhelpfulCount} + 1` })
        .where(eq(chatKnowledge.id, knowledgeId))
        .returning();
      if (k && settings.learning.autoBoost) {
        const boost = computeBoost(k.helpfulCount, k.unhelpfulCount, settings.learning.minFeedback, settings.learning.maxBoost);
        if (boost !== k.boost) {
          await db.update(chatKnowledge).set({ boost }).where(eq(chatKnowledge.id, k.id));
          await chatEvent('learning_boost', { conversationId: convId, data: { knowledgeId: k.id, from: k.boost, to: boost } });
          invalidateKnowledgeIndex();
        }
      }
      if (k && !helpful && k.unhelpfulCount >= 3 && k.unhelpfulCount > k.helpfulCount && k.status === 'published') {
        await chatEvent('knowledge_flagged', { data: { knowledgeId: k.id, helpful: k.helpfulCount, unhelpful: k.unhelpfulCount } });
      }
    }
  }
  if (!helpful && question) await recordUnresolved(question, 'unhelpful', convId, null);
  return { ok: true, knowledgeId, question };
}

async function upsertProposal(kind: string, dedupKey: string, payload: Record<string, unknown>, opts: { knowledgeId?: string | null; convId?: string | null; userId?: string | null }) {
  const [existing] = await db.select().from(chatProposals).where(and(eq(chatProposals.kind, kind), eq(chatProposals.dedupKey, dedupKey)));
  if (existing) {
    if (existing.status !== 'pending' || !opts.convId || existing.supportConversations.includes(opts.convId)) return existing;
    const [row] = await db
      .update(chatProposals)
      .set({ support: existing.support + 1, supportConversations: [...existing.supportConversations, opts.convId].slice(-50) })
      .where(eq(chatProposals.id, existing.id))
      .returning();
    return row!;
  }
  const [row] = await db
    .insert(chatProposals)
    .values({ kind, dedupKey, payload, knowledgeId: opts.knowledgeId ?? null, sourceConversationId: opts.convId ?? null, proposedById: opts.userId ?? null, supportConversations: opts.convId ? [opts.convId] : [] })
    .onConflictDoNothing()
    .returning();
  return row ?? null;
}

/** L'utilisateur a confirmé, après clarification, que sa formulation correspondait à cette connaissance. */
export async function recordVariantSupport(knowledgeId: string, text: string, convId: string) {
  const sample = anonymize(text, { names: await conversationNames(convId) }).trim().slice(0, 300);
  if (!sample || sample.includes('[') || normalize(sample).split(' ').length < 2) return;
  const p = await upsertProposal('variant', `${knowledgeId}:${normalize(sample)}`, { text: sample }, { knowledgeId, convId });
  if (!p || p.status !== 'pending') return;
  const settings = await getChatSettings();
  if (!settings.learning.autoVariants || p.support < settings.learning.variantSupport) return;
  // Le seuil porte sur des auteurs distincts, pas sur des conversations.
  const actors = await distinctActors(p.supportConversations);
  if (actors < settings.learning.variantSupport) return;
  const [k] = await db.select().from(chatKnowledge).where(eq(chatKnowledge.id, knowledgeId));
  if (!k || isSensitiveKind(k.kind) || k.status !== 'published') return;
  if (!k.variants.some((v) => normalize(v) === normalize(sample))) {
    await recordRevision(k, 'auto_variant', null, `Formulation confirmée par ${actors} personnes distinctes`);
    await db.update(chatKnowledge).set({ variants: [...k.variants, sample], version: k.version + 1 }).where(eq(chatKnowledge.id, k.id));
    invalidateKnowledgeIndex();
  }
  await db.update(chatProposals).set({ status: 'approved', reviewedAt: new Date(), reviewNote: 'Ajout automatique (niveau 1)' }).where(eq(chatProposals.id, p.id));
  await chatEvent('learning_variant_auto', { data: { knowledgeId, support: p.support, actors } });
}

/** « Ajouter à la base de connaissances » depuis une réponse d'un collaborateur : proposition anonymisée. */
export async function proposeFromStaffMessage(convId: string, messageId: string, user: SessionUser) {
  const [m] = await db.select().from(chatMessages).where(and(eq(chatMessages.id, messageId), eq(chatMessages.conversationId, convId), eq(chatMessages.author, 'staff'), eq(chatMessages.visibility, 'public')));
  if (!m) return { ok: false as const, message: 'Message introuvable.' };
  const [q] = await db
    .select({ body: chatMessages.body })
    .from(chatMessages)
    .where(and(eq(chatMessages.conversationId, convId), sql`${chatMessages.author} in ('client','visitor')`, lte(chatMessages.createdAt, m.createdAt)))
    .orderBy(sql`${chatMessages.createdAt} desc`)
    .limit(1);
  const [conv] = await db.select({ category: chatConversations.lastCategory }).from(chatConversations).where(eq(chatConversations.id, convId));
  const names = await conversationNames(convId);
  const payload = { question: anonymize(q?.body ?? '', { names }).slice(0, 1000), answer: anonymize(m.body, { names }).slice(0, 4000), category: conv?.category ?? '' };
  const p = await upsertProposal('knowledge', `msg:${messageId}`, payload, { convId, userId: user.id });
  await chatEvent('proposal_created', { conversationId: convId, userId: user.id, data: { kind: 'knowledge', proposalId: p?.id } });
  return { ok: true as const, message: 'Proposition envoyée en validation (données personnelles retirées). Relisez-la avant publication.' };
}

export async function proposeAnswerChange(k: ChatKnowledge, changes: Partial<ChatKnowledge>, user: SessionUser, note: string) {
  const p = await upsertProposal('answer_change', `${k.id}:${Date.now()}`, { changes, note, baseVersion: k.version }, { knowledgeId: k.id, userId: user.id });
  await chatEvent('proposal_created', { userId: user.id, data: { kind: 'answer_change', knowledgeId: k.id, proposalId: p?.id } });
}

export async function proposeSynonym(term: string, equivalent: string, user: SessionUser) {
  await upsertProposal('synonym', `${normalize(term)}=${normalize(equivalent)}`, { term: normalize(term), equivalent: normalize(equivalent) }, { userId: user.id });
}

/** Une connaissance sensible ne peut être validée par son auteur si le réglage « quatre yeux » est actif. */
export async function canValidate(user: SessionUser, kind: string, authorId: string | null): Promise<string | null> {
  if (!(await hasChat(user, 'chat:validate'))) return 'Validation réservée aux collaborateurs habilités.';
  const settings = await getChatSettings();
  if (settings.learning.fourEyes && isSensitiveKind(kind) && authorId && authorId === user.id) return 'Information sensible : la validation doit être faite par une autre personne que l’auteur.';
  return null;
}

export async function reviewProposal(id: string, user: SessionUser, decision: 'approve' | 'reject', edits: { title?: string; question?: string; answer?: string; kind?: string; intentId?: string | null; note?: string } = {}) {
  const [p] = await db.select().from(chatProposals).where(and(eq(chatProposals.id, id), eq(chatProposals.status, 'pending')));
  if (!p) return { ok: false as const, message: 'Proposition déjà traitée ou introuvable.' };
  if (!(await hasChat(user, 'chat:validate'))) return { ok: false as const, message: 'Validation réservée aux collaborateurs habilités.' };
  if (decision === 'reject') {
    await db.update(chatProposals).set({ status: 'rejected', reviewedById: user.id, reviewedAt: new Date(), reviewNote: edits.note ?? null }).where(eq(chatProposals.id, id));
    await chatEvent('proposal_rejected', { userId: user.id, data: { proposalId: id, kind: p.kind } });
    return { ok: true as const, message: 'Proposition rejetée.' };
  }
  if (p.kind === 'variant' && p.knowledgeId) {
    const [k] = await db.select().from(chatKnowledge).where(eq(chatKnowledge.id, p.knowledgeId));
    const text = String(edits.question ?? p.payload.text ?? '').trim();
    if (!k || !text) return { ok: false as const, message: 'Connaissance introuvable.' };
    if (!k.variants.some((v) => normalize(v) === normalize(text))) {
      await recordRevision(k, 'variant_added', user.id, 'Formulation validée');
      await db.update(chatKnowledge).set({ variants: [...k.variants, text], version: k.version + 1 }).where(eq(chatKnowledge.id, k.id));
    }
  } else if (p.kind === 'synonym') {
    const term = String(p.payload.term ?? '');
    const eqv = String(p.payload.equivalent ?? '');
    const [s] = await db.select().from(chatSynonyms).where(eq(chatSynonyms.term, term));
    if (s) await db.update(chatSynonyms).set({ equivalents: [...new Set([...s.equivalents, eqv])] }).where(eq(chatSynonyms.id, s.id));
    else await db.insert(chatSynonyms).values({ term, equivalents: [eqv] });
  } else if (p.kind === 'knowledge') {
    // Aucune sensibilité par défaut : le valideur doit la choisir explicitement.
    if (!edits.kind || !KNOWLEDGE_KIND_VALUES.includes(edits.kind as never)) return { ok: false as const, message: 'Choisissez explicitement le type (sensibilité) de l’information avant de valider.' };
    const kind = edits.kind;
    const blocked = await canValidate(user, kind, p.proposedById);
    if (blocked) return { ok: false as const, message: blocked };
    const answer = (edits.answer ?? String(p.payload.answer ?? '')).trim();
    const question = (edits.question ?? String(p.payload.question ?? '')).trim();
    if (!answer || !question) return { ok: false as const, message: 'Question et réponse requises.' };
    const [k] = await db
      .insert(chatKnowledge)
      .values({ title: edits.title?.trim() || question.slice(0, 120), category: String(p.payload.category ?? ''), kind, questions: [question], answer, intentId: edits.intentId ?? null, status: 'published', authorId: p.proposedById, validatorId: user.id, validatedAt: new Date(), source: 'Résolution d’une conversation' })
      .returning();
    await recordRevision(k!, 'created_from_proposal', user.id, edits.note ?? null);
  } else if (p.kind === 'answer_change' && p.knowledgeId) {
    const [k] = await db.select().from(chatKnowledge).where(eq(chatKnowledge.id, p.knowledgeId));
    if (!k) return { ok: false as const, message: 'Connaissance introuvable.' };
    const changes = (p.payload.changes ?? {}) as Partial<ChatKnowledge>;
    const blocked = await canValidate(user, String(changes.kind ?? k.kind), p.proposedById);
    if (blocked) return { ok: false as const, message: blocked };
    await recordRevision(k, 'before_change', user.id, String(p.payload.note ?? ''));
    const { id: _i, createdAt: _c, updatedAt: _u, ...safe } = changes as Record<string, unknown>;
    await db
      .update(chatKnowledge)
      .set({ ...(safe as Partial<typeof chatKnowledge.$inferInsert>), version: k.version + 1, validatorId: user.id, validatedAt: new Date() })
      .where(eq(chatKnowledge.id, k.id));
  }
  await db.update(chatProposals).set({ status: 'approved', reviewedById: user.id, reviewedAt: new Date(), reviewNote: edits.note ?? null }).where(eq(chatProposals.id, id));
  await chatEvent('proposal_approved', { userId: user.id, data: { proposalId: id, kind: p.kind } });
  invalidateKnowledgeIndex();
  return { ok: true as const, message: 'Proposition validée et intégrée.' };
}
