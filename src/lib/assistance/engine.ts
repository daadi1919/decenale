import 'server-only';
/**
 * Moteur conversationnel : traite un message ou une action de l'utilisateur et produit la suite
 * de la conversation. Aucun modèle d'IA : normalisation, synonymes, correction orthographique,
 * similarité pondérée (nlu.ts), règles administrables, scénarios et base de connaissances validée.
 *
 * Garanties :
 * - pendant une prise en charge humaine, l'assistant ne répond jamais (vérifié avant chaque envoi) ;
 * - en dessous des seuils de confiance, il demande une précision ou propose un conseiller ;
 * - les données métier viennent uniquement du client authentifié (data.ts) ;
 * - les scores ne sont jamais envoyés au client (ils restent dans les messages, côté serveur).
 */
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatConversations, chatIntents, chatKnowledge, chatMessages, chatScenarioVersions, chatScenarios, claims, type ChatConversation } from '@/lib/db/schema';
import { HUMAN_STATES, isSensitiveKind, type Channel, type ConversationState, type HandoffReason, type Priority } from './config';
import { containsPhrase, decide, match, normalize, smallTalk, splitIntents, contentTokens, type Candidate, type Decision } from './nlu';
import { renderAnswer, variablesIn, plain } from './text';
import { advance, currentPrompt, definitionSchema, requiresAuth, startState, type Effect, type Output, type RunContext, type RunState, type ScenarioDefinition } from './scenario';
import { getChatSettings, chatEvent, makeConversationReference, todayIso } from './server';
import { getKnowledgeIndex, type KnowledgeMeta } from './knowledge';
import { clientContext, publicValues, type ClientContext } from './data';
import { postMessage, requestHuman, resolve, transition } from './handoff';
import { recordFeedback, recordUnresolved, recordVariantSupport } from './learning';
import { loadPartner, supportsOp, enqueueJob } from '@/lib/espace-client/processing';
import { siteBaseUrl } from '@/lib/espace-client/server';

/* ───────────── Contexte de conversation ───────────── */

interface PendingChoice {
  value: string;
  label: string;
  knowledgeId?: string;
}
export interface ConvContext {
  pending?: { type: 'clarify'; question: string; choices: PendingChoice[] } | { type: 'offer_human'; question: string } | null;
  scenario?: RunState | null;
  lastQuestion?: string | null;
  lastKnowledgeId?: string | null;
  urgent?: boolean;
}
const ctxOf = (c: ChatConversation): ConvContext => (c.context ?? {}) as ConvContext;

export type UserAction =
  | { type: 'choose'; value: string }
  | { type: 'human' }
  | { type: 'feedback'; messageId: string; helpful: boolean }
  | { type: 'satisfaction'; score: number; comment?: string }
  | { type: 'cancel_scenario' }
  | { type: 'resolved' }
  | { type: 'files'; count: number };

export interface Actor {
  channel: Channel;
  clientId: string | null;
}

/* ───────────── Création ───────────── */

export async function startConversation(actor: Actor, opts: { visitorTokenHash?: string | null; ipHash?: string | null }) {
  const settings = await getChatSettings();
  const [conv] = await db
    .insert(chatConversations)
    .values({ reference: makeConversationReference(), channel: actor.channel, clientId: actor.clientId, visitorTokenHash: opts.visitorTokenHash ?? null, ipHash: opts.ipHash ?? null, context: {} })
    .returning();
  const values = actor.clientId ? (await clientContext(actor.clientId)).values : await publicValues();
  const welcome = renderAnswer(actor.clientId ? settings.appearance.clientWelcome : settings.appearance.welcome, values);
  const suggestions = actor.clientId ? settings.appearance.clientSuggestions : settings.appearance.suggestions;
  await postMessage(conv!, { author: 'bot', body: welcome, payload: suggestions.length ? { suggestions } : {} });
  await chatEvent('conversation_started', { conversationId: conv!.id, data: { channel: actor.channel } });
  return conv!;
}

/* ───────────── Outils ───────────── */

async function reload(id: string) {
  const [c] = await db.select().from(chatConversations).where(eq(chatConversations.id, id));
  return c!;
}
const isHuman = (c: ChatConversation) => HUMAN_STATES.includes(c.state as ConversationState);

async function setContext(convId: string, ctx: ConvContext, patch: Partial<typeof chatConversations.$inferInsert> = {}) {
  await db
    .update(chatConversations)
    .set({ context: ctx as Record<string, unknown>, updatedAt: new Date(), ...patch })
    .where(eq(chatConversations.id, convId));
}

/** Message de l'assistant, seulement si aucun collaborateur n'a pris la main entre-temps. */
async function botSay(convId: string, body: string, payload: Record<string, unknown> = {}) {
  const [c] = await db.select({ state: chatConversations.state }).from(chatConversations).where(eq(chatConversations.id, convId));
  if (!c || HUMAN_STATES.includes(c.state as ConversationState) || c.state === 'closed' || c.state === 'archived') return null;
  return postMessage({ id: convId }, { author: 'bot', body, payload });
}

interface Env {
  settings: Awaited<ReturnType<typeof getChatSettings>>;
  client: ClientContext | null;
  values: Record<string, string>;
  index: Awaited<ReturnType<typeof getKnowledgeIndex>>;
}
async function loadEnv(conv: ChatConversation, selectedContractId?: string | null): Promise<Env> {
  const settings = await getChatSettings();
  const client = conv.clientId ? await clientContext(conv.clientId, selectedContractId) : null;
  const values = client ? client.values : await publicValues();
  const index = await getKnowledgeIndex(conv.channel as Channel, { boost: settings.learning.autoBoost, maxBoost: settings.learning.maxBoost });
  return { settings, client, values, index };
}

/** Connaissance réservée à un fournisseur ou à un type de contrat : uniquement si le client en a un. */
function contextAccepts(env: Env, meta: KnowledgeMeta | undefined): boolean {
  if (!meta) return false;
  if (!meta.partnerId && !meta.contractType) return true;
  if (!env.client) return false;
  if (meta.partnerId && !env.client.partnerIds.includes(meta.partnerId)) return false;
  if (meta.contractType && !env.client.contractTypes.includes(meta.contractType.toLowerCase())) return false;
  return true;
}

function classify(text: string, env: Env): { decision: Decision; candidates: Candidate[] } {
  const r = match(text, env.index.index, 6, (d) => contextAccepts(env, env.index.meta.get(d.id)));
  return { decision: decide(r.candidates, env.settings.thresholds), candidates: r.candidates };
}

/* ───────────── Point d'entrée : message texte ───────────── */

export async function handleUserMessage(convIn: ChatConversation, rawText: string, opts: { fileId?: string | null; trace?: Record<string, unknown> } = {}): Promise<void> {
  const text = plain(rawText, 2000).trim();
  if (!text && !opts.fileId) return;
  const settings = await getChatSettings();
  let conv = convIn;

  // Réouverture d'une conversation résolue.
  if (conv.state === 'resolved') {
    const days = settings.conversation.reopenDays;
    const recent = days > 0 && conv.resolvedAt && Date.now() - conv.resolvedAt.getTime() < days * 86_400_000;
    if (recent) {
      const to: ConversationState = settings.conversation.reopenTo === 'human' && conv.assignedToId ? 'assigned' : 'bot_active';
      conv = (await transition(conv.id, to, { resolvedAt: null, resolvedBy: null, handoffSeq: to === 'assigned' ? conv.handoffSeq + 1 : conv.handoffSeq }, { event: 'reopened' })) ?? conv;
    }
  }
  if (conv.state === 'closed' || conv.state === 'archived' || conv.state === 'resolved') return;

  await postMessage(conv, { author: conv.clientId ? 'client' : 'visitor', body: text || 'Pièce jointe', kind: opts.fileId ? 'file' : 'text', fileId: opts.fileId ?? null, payload: opts.trace ? { trace: opts.trace } : {} });
  await db
    .update(chatConversations)
    .set({ lastUserMessageAt: new Date(), userMessages: conv.userMessages + 1, subject: conv.subject ?? (text.slice(0, 120) || null) })
    .where(eq(chatConversations.id, conv.id));

  // Prise en charge humaine : l'assistant reste silencieux.
  if (isHuman(conv)) {
    if (conv.state === 'waiting_customer') await transition(conv.id, 'human_active', {}, { event: 'customer_replied' });
    return;
  }
  const ctx = ctxOf(conv);
  if (opts.fileId) {
    // La pièce jointe d'une étape de scénario est prise en compte par l'action « files ».
    if (ctx.scenario?.status !== 'waiting_input') await botSay(conv.id, 'J’ai bien reçu votre pièce jointe. Elle sera consultable par le conseiller qui traitera votre demande.');
    return;
  }
  if (!text) return;

  const env = await loadEnv(conv);
  const enabled = (r: HandoffReason) => env.settings.handoff.enabledReasons.includes(r);

  // Règles prioritaires : réclamation, demande explicite de conseiller, urgence.
  const urgent = Boolean(containsPhrase(text, env.settings.handoff.urgentPhrases));
  if (enabled('complaint') && containsPhrase(text, env.settings.handoff.complaintPhrases)) {
    await botSay(conv.id, 'Je comprends votre mécontentement. Votre réclamation est transmise à un conseiller, qui reprendra cette conversation.');
    await requestHuman(conv.id, 'complaint', { note: 'Réclamation détectée', priority: urgent ? 'urgent' : null });
    return;
  }
  if (enabled('explicit_request') && containsPhrase(text, env.settings.handoff.requestPhrases)) {
    await requestHuman(conv.id, 'explicit_request', { priority: urgent ? 'urgent' : null });
    return;
  }

  // Scénario en cours : la saisie est une réponse à l'étape.
  if (ctx.scenario && (ctx.scenario.status === 'waiting_input' || ctx.scenario.status === 'running')) {
    if (/^(annuler|stop|arreter|quitter)$/.test(normalize(text))) return runScenarioEvent(conv, env, { type: 'cancel' });
    return runScenarioEvent(conv, env, { type: 'input', value: text });
  }

  // Réponse « inutile » : on n'insiste pas.
  if (enabled('unhelpful') && containsPhrase(text, env.settings.handoff.unhelpfulPhrases)) {
    if (ctx.lastQuestion) await recordUnresolved(ctx.lastQuestion, 'unhelpful', conv.id, null);
    return failure(conv, env, ctx, text, 'unhelpful');
  }

  // Réponses courtes à une question en attente.
  const st = smallTalk(text);
  if (ctx.pending?.type === 'offer_human' && (st === 'yes' || st === 'no')) {
    if (st === 'yes') {
      await setContext(conv.id, { ...ctx, pending: null });
      await requestHuman(conv.id, conv.failCount > 0 ? 'low_confidence' : 'no_knowledge', { note: ctx.pending.question ? `Question : ${ctx.pending.question.slice(0, 200)}` : null });
      return;
    }
    await setContext(conv.id, { ...ctx, pending: null }, { failCount: 0, clarifyCount: 0 });
    await botSay(conv.id, 'Très bien. Vous pouvez reformuler votre question à tout moment.');
    return;
  }
  if (ctx.pending?.type === 'clarify') {
    // Choix saisi au clavier : numéro ou libellé.
    const n = normalize(text);
    const pick = ctx.pending.choices.find((c, i) => n === String(i + 1) || normalize(c.label) === n);
    if (pick) {
      await handleAction(conv, { type: 'choose', value: pick.value });
      return;
    }
  }
  if (st === 'greeting') {
    await botSay(conv.id, 'Bonjour ! Quelle est votre question ?');
    return;
  }
  if (st === 'thanks' || st === 'bye') {
    await botSay(conv.id, st === 'thanks' ? 'Avec plaisir. Avez-vous une autre question ?' : 'Au revoir et bonne journée !', st === 'thanks' ? { actions: ['resolved'] } : {});
    return;
  }

  // Recherche, en tenant compte de la question précédente pour un message incomplet.
  const segments = splitIntents(text);
  if (segments.length > 1) return multiIntent(conv, env, ctx, text, segments);
  let { decision, candidates } = classify(text, env);
  // Repli sur le contexte uniquement pour une précision courte formée de mots connus de la base
  // (« et pour l’attestation ? ») : jamais pour une phrase sans rapport.
  const toks = contentTokens(normalize(text)).filter((t) => t.length >= 3);
  if (decision.kind !== 'answer' && ctx.lastQuestion && toks.length <= 3 && toks.every((t) => env.index.index.vocab.words.has(t))) {
    const combined = classify(`${ctx.lastQuestion} ${text}`, env);
    if (combined.decision.kind === 'answer' || (decision.kind === 'not_understood' && combined.decision.kind === 'clarify')) ({ decision, candidates } = combined);
  }
  if (urgent && conv.priority !== 'urgent') await db.update(chatConversations).set({ priority: 'urgent' }).where(eq(chatConversations.id, conv.id));

  if (decision.kind === 'answer') return answerWith(conv, env, { ...ctx, pending: null }, decision.candidate, text);
  if (decision.kind === 'clarify') return clarify(conv, env, ctx, text, decision.candidates);
  await recordUnresolved(text, candidates[0] ? 'no_answer' : 'not_understood', conv.id, candidates[0] ? { intentKey: candidates[0].doc.intentKey, score: candidates[0].score } : null);
  return failure(conv, env, ctx, text, 'not_understood', candidates);
}

/* ───────────── Décisions ───────────── */

async function answerWith(conv: ChatConversation, env: Env, ctx: ConvContext, c: Candidate, question: string, opts: { confirmed?: boolean } = {}) {
  const meta = env.index.meta.get(c.doc.id);
  if (!meta) return failure(conv, env, ctx, question, 'not_understood');
  await setContext(conv.id, { ...ctx, pending: null, lastQuestion: question, lastKnowledgeId: meta.id }, { clarifyCount: 0, failCount: 0, lastIntentKey: meta.intentKey, lastCategory: meta.category || null, lastConfidence: c.score, state: conv.state === 'clarification_required' ? 'bot_active' : conv.state });
  await db.update(chatKnowledge).set({ usageCount: sql`${chatKnowledge.usageCount} + 1`, lastUsedAt: new Date() }).where(eq(chatKnowledge.id, meta.id));
  if (meta.intentId) await db.update(chatIntents).set({ matchCount: sql`${chatIntents.matchCount} + 1` }).where(eq(chatIntents.id, meta.intentId));
  if (opts.confirmed) await recordVariantSupport(meta.id, question, conv.id);

  // Intention liée à un scénario : on le démarre.
  if (meta.scenarioId) {
    const started = await startScenario(conv, env, meta.scenarioId);
    if (started) return;
  }
  const body = buildAnswer(meta, env, conv);
  await botSay(conv.id, body, { knowledgeId: meta.id, question: question.slice(0, 500), intentKey: meta.intentKey, score: c.score, feedback: true, links: [...meta.links, ...meta.documents].slice(0, 6) });
  await chatEvent('answered', { conversationId: conv.id, data: { knowledgeId: meta.id, intentKey: meta.intentKey, score: c.score } });
  if (meta.alwaysHuman && env.settings.handoff.enabledReasons.includes('human_decision')) {
    await requestHuman(conv.id, 'human_decision', { note: `Sujet nécessitant un conseiller : ${meta.intentLabel ?? meta.title}` });
  }
}

function buildAnswer(meta: KnowledgeMeta, env: Env, conv: ChatConversation): string {
  const variants = [meta.answer, ...meta.altAnswers].filter((a) => a.trim());
  const template = variants.length ? variants[Math.floor(Date.now() / 1000) % variants.length]! : meta.answer;
  if (!env.client && variablesIn(template).needsAuth) {
    return `Cette information dépend de votre dossier personnel. Connectez-vous à votre espace client (${siteBaseUrl()}/espace-client) : je pourrai alors vous répondre précisément.`;
  }
  let body = renderAnswer(template, env.values);
  if (isSensitiveKind(meta.kind)) body += '\n\nCette information est générale : seules les conditions de votre contrat et la décision de l’assureur font foi. Un conseiller peut vérifier votre situation.';
  void conv;
  return body;
}

async function clarify(conv: ChatConversation, env: Env, ctx: ConvContext, question: string, candidates: Candidate[]) {
  const count = conv.clarifyCount + 1;
  if (count > env.settings.handoff.maxClarifications) {
    await recordUnresolved(question, 'ambiguous', conv.id, { intentKey: candidates[0]?.doc.intentKey ?? null, score: candidates[0]?.score ?? 0 });
    return failure(conv, env, ctx, question, 'low_confidence', candidates);
  }
  const choices: PendingChoice[] = candidates.map((c) => ({ value: `k:${c.doc.id}`, label: c.doc.label, knowledgeId: c.doc.id }));
  choices.push({ value: 'none', label: 'Aucune de ces propositions' });
  await setContext(conv.id, { ...ctx, pending: { type: 'clarify', question, choices }, lastQuestion: question }, { clarifyCount: count, state: 'clarification_required', lastConfidence: candidates[0]?.score ?? null });
  await botSay(conv.id, candidates.length === 1 ? 'Je veux être sûr de bien comprendre. Votre question concerne-t-elle ce sujet ?' : 'Je veux être sûr de bien comprendre. Votre question concerne-t-elle l’un de ces sujets ?', {
    choices: choices.map(({ value, label }) => ({ value, label })),
    intentKey: candidates[0]?.doc.intentKey,
    scores: candidates.map((c) => c.score),
  });
}

async function failure(conv: ChatConversation, env: Env, ctx: ConvContext, question: string, reason: 'not_understood' | 'low_confidence' | 'unhelpful', candidates: Candidate[] = []) {
  const fails = conv.failCount + 1;
  const limit = env.settings.handoff.maxFailures;
  const handoffReason: HandoffReason = reason === 'unhelpful' ? 'unhelpful' : reason === 'low_confidence' ? 'low_confidence' : 'no_knowledge';
  const canHandoff = env.settings.handoff.enabledReasons.includes(handoffReason);
  await db.update(chatConversations).set({ failCount: fails, lastConfidence: candidates[0]?.score ?? null }).where(eq(chatConversations.id, conv.id));
  if ((fails >= limit || reason === 'unhelpful') && canHandoff) {
    if (env.settings.handoff.autoOnFailures) {
      await setContext(conv.id, { ...ctx, pending: null, lastQuestion: question });
      await botSay(conv.id, 'Je préfère confier votre question à un conseiller plutôt que de risquer une réponse inexacte.');
      await requestHuman(conv.id, handoffReason, { note: `Question : ${question.slice(0, 200)}` });
      return;
    }
    await setContext(conv.id, { ...ctx, pending: { type: 'offer_human', question }, lastQuestion: question }, { state: 'bot_active' });
    await botSay(conv.id, 'Je ne parviens pas à vous répondre avec certitude. Souhaitez-vous qu’un conseiller prenne le relais dans cette conversation ?', {
      choices: [
        { value: 'human', label: 'Oui, un conseiller' },
        { value: 'rephrase', label: 'Non, je reformule' },
      ],
    });
    return;
  }
  // Sujets proches (sous le seuil de clarification) proposés comme pistes, jamais comme réponse.
  const near = candidates.filter((c) => c.score >= Math.max(30, env.settings.thresholds.clarify - 20)).slice(0, 3);
  await setContext(conv.id, { ...ctx, pending: near.length ? { type: 'clarify', question, choices: near.map((c) => ({ value: `k:${c.doc.id}`, label: c.doc.label, knowledgeId: c.doc.id })) } : null, lastQuestion: question }, { state: 'bot_active' });
  const body = reason === 'unhelpful' ? 'Désolé que ma réponse ne vous aide pas. Pouvez-vous préciser votre question ?' : 'Je ne suis pas certain d’avoir compris. Pouvez-vous reformuler, en précisant par exemple le contrat ou la démarche concernés ?';
  await botSay(conv.id, near.length ? `${body}\n\nPeut-être cherchez-vous l’un de ces sujets :` : body, {
    choices: [...near.map((c) => ({ value: `k:${c.doc.id}`, label: c.doc.label })), ...(canHandoff ? [{ value: 'human', label: 'Parler à un conseiller' }] : [])],
  });
}

async function multiIntent(conv: ChatConversation, env: Env, ctx: ConvContext, text: string, segments: string[]) {
  const results = segments.map((s) => ({ s, ...classify(s, env) }));
  const answers = results.filter((r) => r.decision.kind === 'answer');
  if (!answers.length) {
    const { decision, candidates } = classify(text, env);
    if (decision.kind === 'answer') return answerWith(conv, env, ctx, decision.candidate, text);
    if (decision.kind === 'clarify') return clarify(conv, env, ctx, text, decision.candidates);
    await recordUnresolved(text, 'not_understood', conv.id, null);
    return failure(conv, env, ctx, text, 'not_understood', candidates);
  }
  const seen = new Set<string>();
  const unique = answers.filter((r) => {
    const id = (r.decision as { candidate: Candidate }).candidate.doc.id;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  if (unique.length > 1) await botSay(conv.id, `Votre message comporte ${unique.length} questions ; je vous réponds point par point.`);
  for (const r of unique) await answerWith(conv, env, ctx, (r.decision as { candidate: Candidate }).candidate, r.s);
  const rest = results.filter((r) => r.decision.kind !== 'answer');
  if (rest.length) {
    await recordUnresolved(rest.map((r) => r.s).join(' / '), 'not_understood', conv.id, null);
    await botSay(conv.id, `Je n’ai pas compris cette partie de votre message : « ${rest[0]!.s.slice(0, 120)} ». Pouvez-vous la reformuler ?`);
  }
}

/* ───────────── Actions (boutons) ───────────── */

export async function handleAction(convIn: ChatConversation, action: UserAction): Promise<{ ok: boolean; message?: string }> {
  const conv = await reload(convIn.id);
  const ctx = ctxOf(conv);
  if (action.type === 'feedback') {
    const r = await recordFeedback(conv.id, action.messageId, action.helpful);
    if (!r.ok) return { ok: false, message: 'Avis déjà enregistré.' };
    if (!action.helpful && !isHuman(conv)) {
      const env = await loadEnv(conv);
      await failure(conv, env, ctx, r.question ?? ctx.lastQuestion ?? '', 'unhelpful');
    }
    return { ok: true };
  }
  if (action.type === 'satisfaction') {
    const score = Math.max(1, Math.min(5, Math.round(action.score)));
    await db.update(chatConversations).set({ satisfaction: score, satisfactionComment: action.comment ? plain(action.comment, 1000) : null }).where(eq(chatConversations.id, conv.id));
    await chatEvent('satisfaction', { conversationId: conv.id, data: { score } });
    return { ok: true, message: 'Merci pour votre avis.' };
  }
  if (action.type === 'resolved') {
    if (isHuman(conv)) return { ok: false };
    await resolve(conv.id, null, conv.clientId ? 'client' : 'bot');
    return { ok: true };
  }
  if (action.type === 'human') {
    if (isHuman(conv)) return { ok: true };
    const settings = await getChatSettings();
    if (!settings.handoff.enabledReasons.includes('explicit_request')) return { ok: false, message: 'Transfert indisponible.' };
    await setContext(conv.id, { ...ctx, pending: null });
    await requestHuman(conv.id, conv.failCount > 0 ? 'low_confidence' : 'explicit_request', { note: ctx.lastQuestion ? `Dernière question : ${ctx.lastQuestion.slice(0, 200)}` : null });
    return { ok: true };
  }
  if (isHuman(conv) || conv.state === 'closed' || conv.state === 'archived') return { ok: false };
  const env = await loadEnv(conv);
  if (action.type === 'cancel_scenario') {
    if (ctx.scenario) await runScenarioEvent(conv, env, { type: 'cancel' });
    return { ok: true };
  }
  if (action.type === 'files') {
    if (ctx.scenario?.status === 'waiting_input') await runScenarioEvent(conv, env, { type: 'files', count: action.count });
    return { ok: true };
  }
  // choose
  const v = action.value;
  if (v.startsWith('s:') && ctx.scenario) {
    await postMessage(conv, { author: conv.clientId ? 'client' : 'visitor', body: labelForScenarioChoice(ctx, v.slice(2)) });
    await runScenarioEvent(conv, env, { type: 'input', value: v.slice(2) });
    return { ok: true };
  }
  if (v === 'human') return handleAction(conv, { type: 'human' });
  if (v === 'rephrase') {
    await setContext(conv.id, { ...ctx, pending: null }, { failCount: 0, clarifyCount: 0 });
    await botSay(conv.id, 'Je vous écoute : reformulez votre question.');
    return { ok: true };
  }
  if (v === 'none') {
    const q = ctx.pending?.type === 'clarify' ? ctx.pending.question : (ctx.lastQuestion ?? '');
    await postMessage(conv, { author: conv.clientId ? 'client' : 'visitor', body: 'Aucune de ces propositions' });
    await recordUnresolved(q, 'ambiguous', conv.id, null);
    await failure(conv, env, { ...ctx, pending: null }, q, 'low_confidence');
    return { ok: true };
  }
  if (v.startsWith('k:')) {
    const id = v.slice(2);
    const offered = ctx.pending?.type === 'clarify' ? ctx.pending.choices.find((c) => c.knowledgeId === id) : undefined;
    const meta = env.index.meta.get(id);
    if (!meta || !contextAccepts(env, meta)) return { ok: false, message: 'Sujet indisponible.' };
    const question = ctx.pending?.type === 'clarify' ? ctx.pending.question : (ctx.lastQuestion ?? meta.title);
    await postMessage(conv, { author: conv.clientId ? 'client' : 'visitor', body: offered?.label ?? meta.intentLabel ?? meta.title });
    await answerWith(conv, env, { ...ctx, pending: null }, { doc: { id, intentKey: meta.intentKey, label: meta.title, phrases: [], keywords: [] }, score: 100, phrase: null }, question, { confirmed: Boolean(offered) });
    return { ok: true };
  }
  return { ok: false };
}

function labelForScenarioChoice(ctx: ConvContext, value: string): string {
  void ctx;
  return value === 'oui' ? 'Oui' : value === 'non' ? 'Non' : value;
}

/* ───────────── Scénarios ───────────── */

async function loadVersion(versionId: string): Promise<ScenarioDefinition | null> {
  const [v] = await db.select().from(chatScenarioVersions).where(eq(chatScenarioVersions.id, versionId));
  if (!v) return null;
  const parsed = definitionSchema.safeParse(v.definition);
  return parsed.success ? parsed.data : null;
}

function runCtx(env: Env): RunContext {
  return { contracts: env.client?.contracts ?? [], claims: env.client?.claims ?? [], today: todayIso() };
}

export async function startScenario(conv: ChatConversation, env: Env, scenarioId: string): Promise<boolean> {
  const [s] = await db.select().from(chatScenarios).where(and(eq(chatScenarios.id, scenarioId), eq(chatScenarios.active, true)));
  if (!s?.publishedVersionId) return false;
  if (s.audience !== 'all' && s.audience !== conv.channel) return false;
  const def = await loadVersion(s.publishedVersionId);
  if (!def) return false;
  if (requiresAuth(def) && !conv.clientId) {
    await botSay(conv.id, `Cette démarche nécessite de vous identifier. Connectez-vous à votre espace client (${siteBaseUrl()}/espace-client), puis ouvrez l’assistance : je vous guiderai pas à pas.`);
    return true;
  }
  const state = startState(s.id, s.publishedVersionId, s.title, def, new Date().toISOString());
  await chatEvent('scenario_started', { conversationId: conv.id, data: { scenarioId: s.id, versionId: s.publishedVersionId } });
  await runScenarioEvent(conv, env, { type: 'start' }, state, def);
  return true;
}

async function runScenarioEvent(conv: ChatConversation, env: Env, event: Parameters<typeof advance>[2], stateIn?: RunState, defIn?: ScenarioDefinition) {
  const ctx = ctxOf(await reload(conv.id));
  const state = stateIn ?? ctx.scenario;
  if (!state) return;
  const def = defIn ?? (await loadVersion(state.versionId));
  if (!def) {
    await setContext(conv.id, { ...ctx, scenario: null });
    await botSay(conv.id, 'Cette démarche n’est plus disponible. Un conseiller peut prendre le relais.', { choices: [{ value: 'human', label: 'Parler à un conseiller' }] });
    return;
  }
  let result = advance(def, state, event, runCtx(env), new Date().toISOString());
  // Effets exécutés côté serveur (liste blanche), puis reprise du scénario.
  for (let guard = 0; guard < 10; guard++) {
    await emitOutputs(conv.id, result.outputs, result.error);
    const effect: Effect | undefined = result.effect;
    if (!effect || effect.type === 'end') break;
    if (effect.type === 'handoff') {
      await setContext(conv.id, { ...ctx, scenario: { ...result.state }, pending: null });
      await requestHuman(conv.id, 'scenario', { note: effect.reason || `Scénario « ${state.title} »`, priority: (['low', 'normal', 'high', 'urgent'].includes(effect.priority) ? effect.priority : null) as Priority | null });
      return;
    }
    const outcome = effect.type === 'service' ? await runService(conv, env, effect.service, result.state) : await runProvider(conv, env, effect.operation, result.state);
    result = advance(def, result.state, { type: 'service_result', ...outcome }, runCtx(env), new Date().toISOString());
  }
  const done = ['done', 'cancelled'].includes(result.state.status);
  await setContext(conv.id, { ...ctx, scenario: done ? null : result.state, pending: null });
  if (done) await chatEvent(result.state.status === 'done' ? 'scenario_completed' : 'scenario_cancelled', { conversationId: conv.id, data: { scenarioId: state.scenarioId } });
}

async function emitOutputs(convId: string, outputs: Output[], error?: string) {
  if (error) await botSay(convId, error, { error: true });
  for (const o of outputs) {
    const payload: Record<string, unknown> = {};
    if (o.input) {
      payload.input = { type: o.input.type, required: o.input.required, multiple: o.input.multiple ?? false, maxFiles: o.input.maxFiles, placeholder: o.input.placeholder };
      if (o.input.options?.length) payload.choices = o.input.options.map((c) => ({ value: `s:${c.value}`, label: c.label }));
      payload.scenario = true;
    }
    await botSay(convId, o.text, payload);
  }
}

/** Services autorisés aux scénarios : aucune requête libre, uniquement ces fonctions. */
async function runService(conv: ChatConversation, env: Env, service: string, state: RunState): Promise<{ ok: boolean; value?: unknown; display?: string; text?: string }> {
  const base = siteBaseUrl();
  const contractId = typeof state.answers.contrat === 'string' ? state.answers.contrat : typeof state.answers.contract === 'string' ? state.answers.contract : null;
  switch (service) {
    case 'claims.start_declaration': {
      if (!env.client) return { ok: false, text: 'La déclaration se fait depuis votre espace client.' };
      const owned = contractId && env.client.contracts.some((c) => c.value === contractId);
      const url = `${base}/espace-client/sinistres/nouveau${owned ? `?contrat=${encodeURIComponent(contractId!)}` : ''}`;
      return { ok: true, value: url, display: 'Formulaire de déclaration', text: `Vous pouvez maintenant déclarer votre sinistre avec le formulaire guidé de votre espace (vos réponses y sont enregistrées au fur et à mesure) :\n${url}` };
    }
    case 'contracts.summary':
      return env.client ? { ok: true, text: env.values['contrats.liste'] } : { ok: false };
    case 'claims.summary':
      return env.client ? { ok: true, text: env.values['sinistres.liste'] } : { ok: false };
    case 'attestations.summary':
      return env.client ? { ok: true, text: env.values['attestations.liste'] } : { ok: false };
    case 'quote.link':
      return { ok: true, value: `${base}/devis`, text: `Vous pouvez demander un devis ici : ${base}/devis` };
    case 'contact.save': {
      const name = String(state.answers.nom ?? state.answers.name ?? '').slice(0, 120) || null;
      const email = String(state.answers.email ?? '').slice(0, 200) || null;
      const phone = String(state.answers.telephone ?? state.answers.phone ?? '').slice(0, 40) || null;
      if (conv.clientId || (!email && !phone)) return { ok: false };
      await db.update(chatConversations).set({ visitorName: name, visitorEmail: email, visitorPhone: phone, contactConsentAt: new Date() }).where(eq(chatConversations.id, conv.id));
      return { ok: true, display: 'Coordonnées enregistrées' };
    }
  }
  return { ok: false };
}

/**
 * Étape « fournisseur » : uniquement ce que le connecteur du partenaire déclare réellement prendre
 * en charge. Seule l'actualisation d'un dossier (get_claim) est lancée depuis la conversation,
 * via la file de traitement existante ; les transmissions passent par le module de sinistres.
 */
async function runProvider(conv: ChatConversation, env: Env, operation: string, state: RunState): Promise<{ ok: boolean; value?: unknown; display?: string; text?: string }> {
  if (!env.client) return { ok: false };
  const claimId = typeof state.answers.sinistre === 'string' ? state.answers.sinistre : typeof state.answers.claim === 'string' ? state.answers.claim : null;
  const contractId = typeof state.answers.contrat === 'string' ? state.answers.contrat : typeof state.answers.contract === 'string' ? state.answers.contract : null;
  let partnerId: string | null = null;
  let claim: typeof claims.$inferSelect | undefined;
  if (claimId) {
    [claim] = await db.select().from(claims).where(and(eq(claims.id, claimId), eq(claims.clientId, env.client.clientId)));
    partnerId = claim?.partnerId ?? null;
  } else if (contractId) partnerId = env.client.contractRows.find((c) => c.contract.id === contractId)?.contract.partnerId ?? null;
  const partner = await loadPartner(partnerId);
  const op = operation as Parameters<typeof supportsOp>[1];
  if (!partner || !supportsOp(partner, op)) {
    await chatEvent('provider_unavailable', { conversationId: conv.id, data: { operation, partnerId } });
    return { ok: false, text: 'Cette opération n’est pas disponible automatiquement auprès de l’assureur concerné.' };
  }
  if (operation === 'get_claim' && claim?.externalClaimId) {
    await enqueueJob('sync_claim', { claimId: claim.id }, { dedupKey: `sync_claim:${claim.id}`, claimId: claim.id, partnerId: partner.id });
    return { ok: true, value: true, display: 'Actualisation demandée', text: 'J’ai demandé l’actualisation de votre dossier auprès de l’assureur. Les informations à jour apparaîtront dans votre espace client.' };
  }
  return { ok: true, value: true, display: 'Disponible' };
}

/** Reprise : réaffiche l'étape en attente d'un scénario (après rechargement de la page). */
export async function resumePrompt(conv: ChatConversation): Promise<Output | null> {
  const ctx = ctxOf(conv);
  if (!ctx.scenario || ctx.scenario.status !== 'waiting_input') return null;
  const def = await loadVersion(ctx.scenario.versionId);
  if (!def) return null;
  const env = await loadEnv(conv);
  return currentPrompt(def, ctx.scenario, runCtx(env));
}

/* ───────────── Lecture côté client ───────────── */

/** Messages visibles par le client : jamais les notes internes ni les scores. */
export async function publicMessages(convId: string, afterIso?: string | null) {
  const rows = await db
    .select()
    .from(chatMessages)
    .where(and(eq(chatMessages.conversationId, convId), eq(chatMessages.visibility, 'public')))
    .orderBy(asc(chatMessages.createdAt));
  const after = afterIso ? new Date(afterIso).getTime() : 0;
  return rows
    .filter((m) => m.createdAt.getTime() > after)
    .map((m) => ({
      id: m.id,
      author: m.author,
      authorName: m.author === 'staff' ? m.authorName : null,
      kind: m.kind,
      body: m.body,
      at: m.createdAt.toISOString(),
      fileId: m.fileId,
      choices: Array.isArray(m.payload.choices) ? (m.payload.choices as { value: string; label: string }[]) : undefined,
      suggestions: Array.isArray(m.payload.suggestions) ? (m.payload.suggestions as string[]) : undefined,
      links: Array.isArray(m.payload.links) ? (m.payload.links as { label: string; url: string }[]) : undefined,
      input: m.payload.input as Record<string, unknown> | undefined,
      feedback: m.payload.feedback === true ? (m.feedback ?? 0) : undefined,
      actions: Array.isArray(m.payload.actions) ? (m.payload.actions as string[]) : undefined,
      satisfaction: m.payload.satisfaction === true || undefined,
      contactPrompt: typeof m.payload.contactPrompt === 'string' ? m.payload.contactPrompt : undefined,
    }));
}

export async function markReadByClient(convId: string) {
  await db
    .update(chatMessages)
    .set({ readByClientAt: new Date() })
    .where(and(eq(chatMessages.conversationId, convId), inArray(chatMessages.author, ['staff', 'bot', 'system']), eq(chatMessages.visibility, 'public')));
}
