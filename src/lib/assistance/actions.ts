'use server';
/**
 * Actions de l'administration de l'assistance. Chaque action vérifie le droit requis côté
 * serveur ; aucune n'exécute de requête construite à partir d'un texte saisi.
 */
import { revalidatePath } from 'next/cache';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { chatAgents, chatConversations, chatEmails, chatEmailTemplates, chatIntents, chatKnowledge, chatScenarioVersions, chatScenarios, chatSynonyms, chatUnresolved, clientAccounts } from '@/lib/db/schema';
import { AuthError, type SessionUser } from '@/lib/auth/session';
import type { ActionResult } from '@/lib/admin/action-result';
import { sendEmail } from '@/lib/notifications';
import { getSettings } from '@/lib/content/queries';
import {
  AUDIENCE_VALUES,
  chatSettingsSchema,
  KNOWLEDGE_KIND_VALUES,
  KNOWLEDGE_STATUS_VALUES,
  PRIORITY_VALUES,
  parseChatSettings,
  type ChatPermission,
  type ChatSettings,
  type KnowledgeStatus,
} from './config';
import { assertChat, chatEvent, getChatSettings, hasChat, saveChatSettings } from './server';
import { addNote, agentName, closeConversation, reopenConversation, reactivateBot, reassign, release, resolve, setPriority, setWaiting, staffReply, takeOver } from './handoff';
import { invalidateKnowledgeIndex, recordRevision } from './knowledge';
import { canValidate, proposeFromStaffMessage, reviewProposal } from './learning';
import { validateDefinition } from './scenario';
import { normalize } from './nlu';
import { variablesIn, renderAnswer, plain, STAFF_EMAIL_EXTRA_VARIABLES } from './text';
import { importStarterPack } from './starter';

const str = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const bool = (fd: FormData, k: string) => fd.get(k) === 'on' || fd.get(k) === 'true' || fd.get(k) === '1';
const lines = (fd: FormData, k: string) =>
  str(fd, k)
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
const isUuid = (v: string) => z.uuid().safeParse(v).success;
const fail = (message: string, errors?: string[]): ActionResult => ({ ok: false, message, errors });
const done = (message: string, id?: string): ActionResult => ({ ok: true, message, id });

async function guard(p: ChatPermission): Promise<{ user: SessionUser } | { error: ActionResult }> {
  try {
    return { user: await assertChat(p) };
  } catch (e) {
    return { error: fail(e instanceof AuthError ? e.message : 'Non autorisé.') };
  }
}
const refresh = (...paths: string[]) => ['/admin/assistance', ...paths].forEach((p) => revalidatePath(p));
const outcome = (r: { ok: boolean; message?: string }): ActionResult => (r.ok ? done(r.message ?? 'Enregistré.') : fail(r.message ?? 'Action impossible.'));

/* ───────────── Conversations ───────────── */

export async function takeOverAction(id: string): Promise<ActionResult> {
  const g = await guard('chat:handle');
  if ('error' in g) return g.error;
  const r = await takeOver(id, g.user);
  refresh(`/admin/assistance/conversations/${id}`);
  return outcome(r);
}

export async function replyAction(id: string, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('chat:handle');
  if ('error' in g) return g.error;
  const body = plain(str(fd, 'body'), 8000);
  if (!body) return fail('Message vide.');
  const r = await staffReply(id, g.user, body);
  refresh(`/admin/assistance/conversations/${id}`);
  return r.ok ? done('Réponse envoyée dans la conversation.') : outcome(r);
}

export async function noteAction(id: string, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('chat:handle');
  if ('error' in g) return g.error;
  const body = str(fd, 'body');
  if (!body) return fail('Note vide.');
  const r = await addNote(id, g.user, body);
  refresh(`/admin/assistance/conversations/${id}`);
  return outcome(r);
}

export async function reassignAction(id: string, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('chat:handle');
  if ('error' in g) return g.error;
  const to = str(fd, 'userId');
  if (!isUuid(to)) return fail('Choisissez un collaborateur.');
  const r = await reassign(id, g.user, to, str(fd, 'reason').slice(0, 300));
  refresh(`/admin/assistance/conversations/${id}`);
  return outcome(r);
}

export async function conversationCommand(id: string, command: 'release' | 'resolve' | 'close' | 'reopen' | 'bot' | 'waiting_customer' | 'waiting_provider' | 'human_active' | `priority:${string}`): Promise<ActionResult> {
  const g = await guard('chat:handle');
  if ('error' in g) return g.error;
  let r: { ok: boolean; message?: string };
  if (command === 'release') r = await release(id, g.user);
  else if (command === 'resolve') r = await resolve(id, g.user);
  else if (command === 'close') r = await closeConversation(id, g.user);
  else if (command === 'reopen') r = await reopenConversation(id, g.user);
  else if (command === 'bot') r = await reactivateBot(id, g.user);
  else if (command.startsWith('priority:')) {
    const p = z.enum(PRIORITY_VALUES).safeParse(command.slice(9));
    r = p.success ? await setPriority(id, g.user, p.data) : { ok: false, message: 'Priorité inconnue.' };
  } else r = await setWaiting(id, g.user, command as 'waiting_customer' | 'waiting_provider' | 'human_active');
  refresh(`/admin/assistance/conversations/${id}`, '/admin/assistance/conversations');
  return outcome(r);
}

export async function proposeKnowledgeAction(convId: string, messageId: string): Promise<ActionResult> {
  const g = await guard('chat:handle');
  if ('error' in g) return g.error;
  const r = await proposeFromStaffMessage(convId, messageId, g.user);
  refresh('/admin/assistance/apprentissage');
  return outcome(r);
}

/** E-mail au client depuis la conversation : statut fidèle (« accepté par le service d'envoi », jamais « délivré »). */
export async function emailClientAction(id: string, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('chat:handle');
  if ('error' in g) return g.error;
  const [conv] = await db.select().from(chatConversations).where(eq(chatConversations.id, id));
  if (!conv) return fail('Conversation introuvable.');
  if (conv.assignedToId && conv.assignedToId !== g.user.id && !(await hasChat(g.user, 'chat:supervise'))) return fail('Conversation prise en charge par un autre collaborateur.');
  let to = conv.visitorEmail;
  let firstName = conv.visitorName ?? '';
  if (conv.clientId) {
    const [c] = await db.select({ email: clientAccounts.email, firstName: clientAccounts.firstName }).from(clientAccounts).where(eq(clientAccounts.id, conv.clientId));
    to = c?.email ?? null;
    firstName = c?.firstName ?? '';
  }
  if (!to) return fail('Aucune adresse e-mail connue pour ce contact.');
  const settings = await getChatSettings();
  const vars = { 'client.prenom': firstName, 'conversation.reference': conv.reference, 'conseiller.nom': await agentName(g.user.id), 'cabinet.nom': (await getSettings()).site.name };
  const subject = renderAnswer(str(fd, 'subject'), vars, STAFF_EMAIL_EXTRA_VARIABLES).slice(0, 200);
  const body = renderAnswer(str(fd, 'body'), vars, STAFF_EMAIL_EXTRA_VARIABLES) + (settings.signature ? `\n\n${settings.signature}` : '');
  if (!subject || !body.trim()) return fail('Objet et message requis.');
  const [row] = await db.insert(chatEmails).values({ conversationId: id, toEmail: to, subject, body, templateKey: str(fd, 'template') || null, status: 'sending', sentById: g.user.id }).returning();
  if (!process.env.RESEND_API_KEY || !process.env.NOTIFY_FROM_EMAIL) {
    await db.update(chatEmails).set({ status: 'not_configured', error: 'Service d’envoi non configuré' }).where(eq(chatEmails.id, row!.id));
    refresh(`/admin/assistance/conversations/${id}`);
    return fail('E-mail enregistré mais non envoyé : le service d’envoi n’est pas configuré.');
  }
  const ok = await sendEmail([to], subject, body);
  await db.update(chatEmails).set(ok ? { status: 'sent', sentAt: new Date() } : { status: 'failed', error: 'Refus du service d’envoi' }).where(eq(chatEmails.id, row!.id));
  await chatEvent(ok ? 'email_sent' : 'email_failed', { conversationId: id, userId: g.user.id });
  refresh(`/admin/assistance/conversations/${id}`);
  return ok ? done('E-mail accepté par le service d’envoi (la distribution n’est pas garantie).') : fail('Le service d’envoi a refusé l’e-mail.');
}

/* ───────────── Base de connaissances ───────────── */

const knowledgeForm = z.object({
  title: z.string().trim().min(3, 'Titre trop court').max(200),
  category: z.string().trim().max(80),
  subcategory: z.string().trim().max(80),
  kind: z.enum(KNOWLEDGE_KIND_VALUES, { error: 'Choisissez le type (sensibilité) de l’information.' }),
  audience: z.enum(AUDIENCE_VALUES),
  intentId: z.union([z.uuid(), z.literal('')]),
  partnerId: z.union([z.uuid(), z.literal('')]),
  contractType: z.string().trim().max(80),
  answer: z.string().trim().min(5, 'Réponse trop courte').max(6000),
  conditions: z.string().trim().max(2000),
  source: z.string().trim().max(300),
  validFrom: z.union([z.iso.date(), z.literal('')]),
  validUntil: z.union([z.iso.date(), z.literal('')]),
  reviewAt: z.union([z.iso.date(), z.literal('')]),
});
const linkLines = (fd: FormData, k: string) =>
  lines(fd, k)
    .map((l) => {
      const [label, url] = l.includes('|') ? l.split('|').map((s) => s.trim()) : ['', l];
      return { label: label || url!, url: url! };
    })
    .filter((l) => /^(https?:\/\/|\/)[^\s]*$/.test(l.url))
    .slice(0, 10);

export async function saveKnowledgeAction(id: string | null, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('chat:knowledge');
  if ('error' in g) return g.error;
  const parsed = knowledgeForm.safeParse(Object.fromEntries(['title', 'category', 'subcategory', 'kind', 'audience', 'intentId', 'partnerId', 'contractType', 'answer', 'conditions', 'source', 'validFrom', 'validUntil', 'reviewAt'].map((k) => [k, str(fd, k)])));
  if (!parsed.success) return fail('Formulaire incomplet.', parsed.error.issues.map((i) => i.message));
  const d = parsed.data;
  const questions = lines(fd, 'questions').slice(0, 30);
  if (!questions.length) return fail('Indiquez au moins une question type.');
  const vars = variablesIn([d.answer, ...lines(fd, 'altAnswers')].join('\n'));
  if (vars.unknown.length) return fail(`Variables inconnues : ${vars.unknown.join(', ')}.`);
  if (vars.needsAuth && d.audience === 'public') return fail('Cette réponse utilise des données de client : choisissez le public « Clients connectés » ou « Tous ».');
  const values = {
    title: d.title,
    category: d.category,
    subcategory: d.subcategory,
    kind: d.kind,
    audience: d.audience,
    intentId: d.intentId || null,
    partnerId: d.partnerId || null,
    contractType: d.contractType,
    questions,
    variants: lines(fd, 'variants').slice(0, 60),
    keywords: lines(fd, 'keywords').map(normalize).filter(Boolean).slice(0, 30),
    synonyms: lines(fd, 'synonyms').map(normalize).filter(Boolean).slice(0, 30),
    answer: d.answer,
    altAnswers: lines(fd, 'altAnswers').slice(0, 5),
    conditions: d.conditions,
    source: d.source,
    links: linkLines(fd, 'links'),
    documents: linkLines(fd, 'documents'),
    validFrom: d.validFrom || null,
    validUntil: d.validUntil || null,
    reviewAt: d.reviewAt || null,
  };
  if (!id) {
    const [k] = await db.insert(chatKnowledge).values({ ...values, status: 'draft', authorId: g.user.id }).returning();
    await recordRevision(k!, 'created', g.user.id);
    refresh('/admin/assistance/connaissances');
    return done('Connaissance créée (brouillon).', k!.id);
  }
  const [before] = await db.select().from(chatKnowledge).where(eq(chatKnowledge.id, id));
  if (!before) return fail('Connaissance introuvable.');
  await recordRevision(before, 'updated', g.user.id);
  // Une connaissance publiée modifiée repasse en validation (jamais de contenu non validé en ligne).
  const status: KnowledgeStatus = before.status === 'published' ? 'pending' : (before.status as KnowledgeStatus);
  await db.update(chatKnowledge).set({ ...values, status, version: before.version + 1, updatedAt: new Date() }).where(eq(chatKnowledge.id, id));
  invalidateKnowledgeIndex();
  refresh('/admin/assistance/connaissances', `/admin/assistance/connaissances/${id}`);
  return done(before.status === 'published' ? 'Modifications enregistrées : la connaissance repasse en validation et n’est plus utilisée d’ici là.' : 'Modifications enregistrées.');
}

export async function setKnowledgeStatusAction(id: string, status: KnowledgeStatus): Promise<ActionResult> {
  const g = await guard('chat:knowledge');
  if ('error' in g) return g.error;
  if (!KNOWLEDGE_STATUS_VALUES.includes(status)) return fail('Statut inconnu.');
  const [k] = await db.select().from(chatKnowledge).where(eq(chatKnowledge.id, id));
  if (!k) return fail('Connaissance introuvable.');
  if ((status === 'published' || status === 'pending') && !KNOWLEDGE_KIND_VALUES.includes(k.kind as never)) return fail('Choisissez d’abord le type (sensibilité) de l’information en modifiant la fiche.');
  if (status === 'published') {
    const blocked = await canValidate(g.user, k.kind, k.authorId);
    if (blocked) return fail(blocked);
    if (k.validUntil && k.validUntil < new Date().toISOString().slice(0, 10)) return fail('Date de fin de validité dépassée : mettez-la à jour avant de publier.');
  }
  await recordRevision(k, `status:${status}`, g.user.id);
  await db
    .update(chatKnowledge)
    .set({ status, ...(status === 'published' ? { validatorId: g.user.id, validatedAt: new Date() } : {}), updatedAt: new Date() })
    .where(eq(chatKnowledge.id, id));
  await chatEvent('knowledge_status', { userId: g.user.id, data: { knowledgeId: id, status } });
  invalidateKnowledgeIndex();
  refresh('/admin/assistance/connaissances', `/admin/assistance/connaissances/${id}`);
  return done('Statut mis à jour.');
}


export async function saveIntentAction(id: string | null, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('chat:knowledge');
  if ('error' in g) return g.error;
  const key = normalize(str(fd, 'key')).replace(/\s+/g, '_').slice(0, 60);
  const label = str(fd, 'label').slice(0, 120);
  if (!key || !label) return fail('Clé et libellé requis.');
  const scenarioId = str(fd, 'scenarioId');
  const values = { key, label, category: str(fd, 'category').slice(0, 80), subcategory: str(fd, 'subcategory').slice(0, 80), description: str(fd, 'description').slice(0, 1000), alwaysHuman: bool(fd, 'alwaysHuman'), scenarioId: isUuid(scenarioId) ? scenarioId : null, active: bool(fd, 'active') };
  try {
    if (id) await db.update(chatIntents).set({ ...values, updatedAt: new Date() }).where(eq(chatIntents.id, id));
    else await db.insert(chatIntents).values(values);
  } catch {
    return fail('Cette clé d’intention existe déjà.');
  }
  invalidateKnowledgeIndex();
  refresh('/admin/assistance/connaissances');
  return done('Intention enregistrée.');
}

export async function saveSynonymAction(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('chat:knowledge');
  if ('error' in g) return g.error;
  const term = normalize(str(fd, 'term'));
  const equivalents = str(fd, 'equivalents')
    .split(/[,;\n]/)
    .map(normalize)
    .filter((e) => e && e !== term)
    .slice(0, 30);
  if (!term || !equivalents.length) return fail('Terme et équivalents requis.');
  const kind = z.enum(['synonym', 'abbreviation', 'expression']).catch('synonym').parse(str(fd, 'kind'));
  await db
    .insert(chatSynonyms)
    .values({ term, equivalents, kind })
    .onConflictDoUpdate({ target: chatSynonyms.term, set: { equivalents, kind, active: true, updatedAt: new Date() } });
  invalidateKnowledgeIndex();
  refresh('/admin/assistance/connaissances');
  return done('Synonymes enregistrés.');
}

export async function toggleSynonymAction(id: string, active: boolean): Promise<ActionResult> {
  const g = await guard('chat:knowledge');
  if ('error' in g) return g.error;
  await db.update(chatSynonyms).set({ active, updatedAt: new Date() }).where(eq(chatSynonyms.id, id));
  invalidateKnowledgeIndex();
  refresh('/admin/assistance/connaissances');
  return done(active ? 'Réactivé.' : 'Désactivé.');
}

export async function importStarterAction(): Promise<ActionResult> {
  const g = await guard('chat:knowledge');
  if ('error' in g) return g.error;
  const r = await importStarterPack(g.user.id);
  invalidateKnowledgeIndex();
  refresh('/admin/assistance/connaissances', '/admin/assistance/scenarios');
  return done(`Import terminé : ${r.intents} intention(s), ${r.knowledge} connaissance(s) en attente de validation, ${r.synonyms} synonyme(s), ${r.scenarios} scénario(s) en brouillon. Rien n’est utilisé avant validation.`);
}

/* ───────────── Scénarios ───────────── */

export async function saveScenarioAction(id: string | null, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('chat:scenarios');
  if ('error' in g) return g.error;
  const key = normalize(str(fd, 'key')).replace(/\s+/g, '_').slice(0, 60);
  const title = str(fd, 'title').slice(0, 120);
  if (!key || !title) return fail('Clé et titre requis.');
  let draft: unknown;
  try {
    draft = JSON.parse(str(fd, 'definition') || '{"steps":[]}');
  } catch {
    return fail('Définition illisible (JSON invalide).');
  }
  const partnerId = str(fd, 'partnerId');
  const values = {
    key,
    title,
    description: str(fd, 'description').slice(0, 1000),
    audience: z.enum(AUDIENCE_VALUES).catch('all').parse(str(fd, 'audience')),
    partnerId: isUuid(partnerId) ? partnerId : null,
    contractType: str(fd, 'contractType').slice(0, 80),
    draft: draft as Record<string, unknown>,
    active: bool(fd, 'active'),
  };
  try {
    if (id) {
      await db.update(chatScenarios).set({ ...values, updatedAt: new Date() }).where(eq(chatScenarios.id, id));
      refresh('/admin/assistance/scenarios', `/admin/assistance/scenarios/${id}`);
      return done('Brouillon enregistré (la version publiée reste inchangée).');
    }
    const [s] = await db.insert(chatScenarios).values(values).returning();
    refresh('/admin/assistance/scenarios');
    return done('Scénario créé.', s!.id);
  } catch {
    return fail('Cette clé de scénario existe déjà.');
  }
}

export async function publishScenarioAction(id: string): Promise<ActionResult> {
  const g = await guard('chat:scenarios');
  if ('error' in g) return g.error;
  const [s] = await db.select().from(chatScenarios).where(eq(chatScenarios.id, id));
  if (!s) return fail('Scénario introuvable.');
  const v = validateDefinition(s.draft);
  if (!v.ok) return fail('Le scénario contient des erreurs.', v.errors);
  const versions = await db.select({ version: chatScenarioVersions.version }).from(chatScenarioVersions).where(eq(chatScenarioVersions.scenarioId, id));
  const next = Math.max(0, ...versions.map((x) => x.version)) + 1;
  const [ver] = await db
    .insert(chatScenarioVersions)
    .values({ scenarioId: id, version: next, definition: v.def as unknown as Record<string, unknown>, publishedById: g.user.id })
    .returning();
  await db.update(chatScenarios).set({ publishedVersionId: ver!.id, updatedAt: new Date() }).where(eq(chatScenarios.id, id));
  await chatEvent('scenario_published', { userId: g.user.id, data: { scenarioId: id, version: next } });
  refresh('/admin/assistance/scenarios', `/admin/assistance/scenarios/${id}`);
  return done(`Version ${next} publiée. Les conversations en cours terminent sur leur version d’origine.`);
}

/* ───────────── Apprentissage ───────────── */

export async function reviewProposalAction(id: string, decision: 'approve' | 'reject', _p: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('chat:validate');
  if ('error' in g) return g.error;
  const kind = str(fd, 'kind');
  const intentId = str(fd, 'intentId');
  const r = await reviewProposal(id, g.user, decision, {
    title: str(fd, 'title') || undefined,
    question: str(fd, 'question') || undefined,
    answer: str(fd, 'answer') || undefined,
    kind: KNOWLEDGE_KIND_VALUES.includes(kind as never) ? kind : undefined,
    intentId: isUuid(intentId) ? intentId : null,
    note: str(fd, 'note') || undefined,
  });
  refresh('/admin/assistance/apprentissage', '/admin/assistance/connaissances');
  return outcome(r);
}

export async function unresolvedAction(id: string, command: 'ignore' | 'reopen' | 'draft'): Promise<ActionResult> {
  const g = await guard('chat:knowledge');
  if ('error' in g) return g.error;
  const [u] = await db.select().from(chatUnresolved).where(eq(chatUnresolved.id, id));
  if (!u) return fail('Question introuvable.');
  if (command === 'draft') {
    const [k] = await db
      .insert(chatKnowledge)
      .values({ title: u.sample.slice(0, 120), questions: [u.sample], answer: 'À rédiger.', kind: '', status: 'draft', authorId: g.user.id, source: 'Question non résolue' })
      .returning();
    await recordRevision(k!, 'created_from_unresolved', g.user.id);
    await db.update(chatUnresolved).set({ status: 'converted', linkedKnowledgeId: k!.id }).where(eq(chatUnresolved.id, id));
    refresh('/admin/assistance/apprentissage', '/admin/assistance/connaissances');
    return done('Brouillon créé : complétez la réponse puis soumettez-la à validation.', k!.id);
  }
  await db.update(chatUnresolved).set({ status: command === 'ignore' ? 'ignored' : 'open' }).where(eq(chatUnresolved.id, id));
  refresh('/admin/assistance/apprentissage');
  return done(command === 'ignore' ? 'Question ignorée.' : 'Question rouverte.');
}

/* ───────────── Équipe, modèles, paramètres ───────────── */

export async function saveAgentAction(userId: string, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('chat:supervise');
  if ('error' in g) return g.error;
  const values = {
    displayName: str(fd, 'displayName').slice(0, 80),
    specialties: str(fd, 'specialties')
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20),
    available: bool(fd, 'available'),
    maxActive: Math.max(0, Math.min(200, Number(str(fd, 'maxActive')) || 0)),
    receivesEmails: bool(fd, 'receivesEmails'),
  };
  await db
    .insert(chatAgents)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: chatAgents.userId, set: { ...values, updatedAt: new Date() } });
  refresh('/admin/assistance/equipe');
  return done('Collaborateur enregistré.');
}

/** Chaque collaborateur habilité peut indiquer sa propre disponibilité. */
export async function setMyAvailabilityAction(available: boolean): Promise<ActionResult> {
  const g = await guard('chat:handle');
  if ('error' in g) return g.error;
  await db
    .insert(chatAgents)
    .values({ userId: g.user.id, available })
    .onConflictDoUpdate({ target: chatAgents.userId, set: { available, updatedAt: new Date() } });
  refresh('/admin/assistance/conversations');
  return done(available ? 'Vous êtes disponible.' : 'Vous êtes indisponible : aucune conversation ne vous sera affectée automatiquement.');
}

export async function setReferentAction(clientId: string, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('chat:supervise');
  if ('error' in g) return g.error;
  const userId = str(fd, 'referentUserId');
  await db
    .update(clientAccounts)
    .set({ referentUserId: isUuid(userId) ? userId : null })
    .where(eq(clientAccounts.id, clientId));
  revalidatePath(`/admin/espace-client/clients/${clientId}`);
  return done('Conseiller référent enregistré.');
}

export async function saveTemplateAction(id: string | null, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('chat:settings');
  if ('error' in g) return g.error;
  const key = normalize(str(fd, 'key')).replace(/\s+/g, '_').slice(0, 60);
  const values = { key, label: str(fd, 'label').slice(0, 120), subject: str(fd, 'subject').slice(0, 200), body: str(fd, 'body').slice(0, 8000), active: bool(fd, 'active') };
  if (!values.key || !values.label || !values.subject || !values.body) return fail('Tous les champs sont requis.');
  try {
    if (id) await db.update(chatEmailTemplates).set({ ...values, updatedAt: new Date() }).where(eq(chatEmailTemplates.id, id));
    else await db.insert(chatEmailTemplates).values(values);
  } catch {
    return fail('Cette clé de modèle existe déjà.');
  }
  refresh('/admin/assistance/modeles');
  return done('Modèle enregistré.');
}

/** Nettoie une saisie : textes des listes rognés, entrées vides retirées. */
function clean(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(clean).filter((x) => !(typeof x === 'string' && !x.trim()));
  if (typeof v === 'string') return v.trim();
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]));
  return v;
}

/** Enregistre une section des paramètres (les autres sections restent inchangées). */
export async function saveSettingsSection(section: keyof ChatSettings, _p: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard(section === 'assignment' || section === 'hours' ? 'chat:supervise' : 'chat:settings');
  if ('error' in g) return g.error;
  const current = await getChatSettings();
  let value: unknown;
  try {
    value = JSON.parse(str(fd, 'value'));
  } catch {
    return fail('Données illisibles.');
  }
  value = clean(value);
  const candidate = { ...current, [section]: value };
  // Le schéma remplace une valeur invalide par sa valeur par défaut : on compare pour la signaler
  // au lieu de l'enregistrer silencieusement.
  const parsed = (chatSettingsSchema.shape[section] as z.ZodType).parse(value) as unknown;
  const changed =
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.keys(value as object).filter((k) => JSON.stringify((parsed as Record<string, unknown>)[k]) !== JSON.stringify((value as Record<string, unknown>)[k]))
      : JSON.stringify(parsed) !== JSON.stringify(value)
        ? [section]
        : [];
  if (changed.length) return fail('Certaines valeurs sont invalides : corrigez-les avant d’enregistrer.', changed.map((k) => `Champ « ${k} »`));
  if (section === 'thresholds') {
    const t = (value as ChatSettings['thresholds']);
    if (t.clarify >= t.direct) return fail('Le seuil de clarification doit être inférieur au seuil de réponse directe.');
  }
  if (section === 'rolePermissions' && g.user.role !== 'admin') return fail('Seul un administrateur peut modifier les droits.');
  await saveChatSettings(parseChatSettings(candidate));
  await chatEvent('settings_changed', { userId: g.user.id, data: { section } });
  refresh('/admin/assistance/parametres', '/admin/assistance/equipe', '/admin/assistance/modeles');
  revalidatePath('/', 'layout');
  return done('Paramètres enregistrés.');
}



