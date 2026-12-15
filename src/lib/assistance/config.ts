/**
 * Assistance (chatbot et prise en charge humaine) : droits, réglages administrables, états des
 * conversations et transitions autorisées. Fichier pur, testable sans serveur.
 * Aucun paramètre métier n'est codé en dur ailleurs : tout est lu depuis ces réglages.
 */
import { z } from 'zod';
import type { Role } from '@/lib/db/schema';

/* ───────────── Droits ───────────── */

export const CHAT_PERMISSIONS = [
  { value: 'chat:read', label: 'Consulter les conversations et le tableau de bord' },
  { value: 'chat:handle', label: 'Prendre en charge et répondre aux conversations' },
  { value: 'chat:supervise', label: 'Réaffecter les conversations des autres collaborateurs' },
  { value: 'chat:knowledge', label: 'Rédiger les connaissances, intentions, synonymes et modèles' },
  { value: 'chat:validate', label: 'Valider et publier les connaissances et propositions' },
  { value: 'chat:scenarios', label: 'Gérer les scénarios conversationnels' },
  { value: 'chat:settings', label: 'Gérer les paramètres, l’affectation et les horaires' },
  { value: 'chat:stats', label: 'Consulter les statistiques' },
  { value: 'chat:logs', label: 'Consulter le journal d’activité' },
] as const;
export type ChatPermission = (typeof CHAT_PERMISSIONS)[number]['value'];
export const CHAT_PERMISSION_VALUES = CHAT_PERMISSIONS.map((p) => p.value) as [ChatPermission, ...ChatPermission[]];
export type ChatRolePermissions = Partial<Record<Exclude<Role, 'admin'>, ChatPermission[]>>;

export function canChat(role: Role, permission: ChatPermission, grants: ChatRolePermissions): boolean {
  if (role === 'admin') return true;
  return (grants[role] ?? []).includes(permission);
}

/* ───────────── États des conversations ───────────── */

export const CONVERSATION_STATES = [
  { value: 'bot_active', label: 'Assistant automatique', tone: 'bg-sky text-navy' },
  { value: 'clarification_required', label: 'Précision demandée', tone: 'bg-amber-100 text-amber-800' },
  { value: 'human_requested', label: 'Conseiller demandé', tone: 'bg-orange-100 text-orange-800' },
  { value: 'waiting_assignment', label: 'En attente d’affectation', tone: 'bg-orange-100 text-orange-800' },
  { value: 'assigned', label: 'Affectée', tone: 'bg-indigo-100 text-indigo-800' },
  { value: 'human_active', label: 'Conseiller en ligne', tone: 'bg-emerald-100 text-emerald-800' },
  { value: 'waiting_customer', label: 'En attente du client', tone: 'bg-slate-100 text-slate-700' },
  { value: 'waiting_provider', label: 'En attente du fournisseur', tone: 'bg-slate-100 text-slate-700' },
  { value: 'resolved', label: 'Résolue', tone: 'bg-emerald-50 text-ok' },
  { value: 'closed', label: 'Clôturée', tone: 'bg-slate-100 text-slate-600' },
  { value: 'archived', label: 'Archivée', tone: 'bg-slate-100 text-slate-500' },
] as const;
export type ConversationState = (typeof CONVERSATION_STATES)[number]['value'];
export const CONVERSATION_STATE_VALUES = CONVERSATION_STATES.map((s) => s.value) as [ConversationState, ...ConversationState[]];
export const stateInfo = (s: string) => CONVERSATION_STATES.find((x) => x.value === s) ?? CONVERSATION_STATES[0];

/** États où le chatbot ne répond jamais (un humain a la main ou va l'avoir). */
export const HUMAN_STATES: ConversationState[] = ['human_requested', 'waiting_assignment', 'assigned', 'human_active', 'waiting_customer', 'waiting_provider'];
/** États « en attente d'un collaborateur » (file d'attente). */
export const QUEUE_STATES: ConversationState[] = ['human_requested', 'waiting_assignment'];
export const OPEN_STATES: ConversationState[] = ['bot_active', 'clarification_required', ...HUMAN_STATES];

/** Transitions autorisées (toute autre transition est refusée). */
export const TRANSITIONS: Record<ConversationState, ConversationState[]> = {
  bot_active: ['bot_active', 'clarification_required', 'human_requested', 'waiting_assignment', 'assigned', 'human_active', 'resolved', 'closed'],
  clarification_required: ['bot_active', 'clarification_required', 'human_requested', 'waiting_assignment', 'assigned', 'human_active', 'resolved', 'closed'],
  human_requested: ['waiting_assignment', 'assigned', 'human_active', 'bot_active', 'resolved', 'closed'],
  waiting_assignment: ['assigned', 'human_active', 'bot_active', 'resolved', 'closed'],
  assigned: ['human_active', 'waiting_assignment', 'assigned', 'bot_active', 'waiting_customer', 'waiting_provider', 'resolved', 'closed'],
  human_active: ['waiting_customer', 'waiting_provider', 'assigned', 'waiting_assignment', 'human_active', 'bot_active', 'resolved', 'closed'],
  waiting_customer: ['human_active', 'waiting_provider', 'assigned', 'waiting_assignment', 'bot_active', 'resolved', 'closed'],
  waiting_provider: ['human_active', 'waiting_customer', 'assigned', 'waiting_assignment', 'bot_active', 'resolved', 'closed'],
  resolved: ['bot_active', 'waiting_assignment', 'assigned', 'human_active', 'closed', 'archived'],
  // Une conversation clôturée ne se rouvre que par un collaborateur (jamais par le client ni le chatbot).
  closed: ['human_active', 'archived'],
  archived: [],
};
export const canTransition = (from: ConversationState, to: ConversationState) => TRANSITIONS[from]?.includes(to) ?? false;

export const PRIORITIES = [
  { value: 'low', label: 'Basse', tone: 'bg-slate-100 text-slate-600', rank: 0 },
  { value: 'normal', label: 'Normale', tone: 'bg-sky text-navy', rank: 1 },
  { value: 'high', label: 'Haute', tone: 'bg-amber-100 text-amber-800', rank: 2 },
  { value: 'urgent', label: 'Urgente', tone: 'bg-red-100 text-red-800', rank: 3 },
] as const;
export type Priority = (typeof PRIORITIES)[number]['value'];
export const PRIORITY_VALUES = PRIORITIES.map((p) => p.value) as [Priority, ...Priority[]];
export const priorityInfo = (p: string) => PRIORITIES.find((x) => x.value === p) ?? PRIORITIES[1];
export const higherPriority = (a: Priority, b: Priority): Priority => (priorityInfo(a).rank >= priorityInfo(b).rank ? a : b);

/** Motifs de transfert vers un conseiller (chacun activable dans les réglages). */
export const HANDOFF_REASONS = [
  { value: 'explicit_request', label: 'Le client demande un conseiller' },
  { value: 'low_confidence', label: 'Compréhension insuffisante après plusieurs tentatives' },
  { value: 'no_knowledge', label: 'Aucune connaissance validée ne correspond' },
  { value: 'unhelpful', label: 'Le client indique que la réponse ne l’aide pas' },
  { value: 'complaint', label: 'Réclamation identifiée' },
  { value: 'human_decision', label: 'Situation nécessitant une décision ou une analyse humaine' },
  { value: 'scenario', label: 'Transfert prévu par un scénario' },
  { value: 'provider_unavailable', label: 'Fonctionnalité indisponible chez le fournisseur' },
  { value: 'technical_error', label: 'Dysfonctionnement technique' },
  { value: 'staff', label: 'Reprise à l’initiative d’un collaborateur' },
] as const;
export type HandoffReason = (typeof HANDOFF_REASONS)[number]['value'];
export const HANDOFF_REASON_VALUES = HANDOFF_REASONS.map((r) => r.value) as [HandoffReason, ...HandoffReason[]];
export const handoffLabel = (r: string | null | undefined) => HANDOFF_REASONS.find((x) => x.value === r)?.label ?? r ?? '';

/* ───────────── Connaissances ───────────── */

export const KNOWLEDGE_STATUSES = [
  { value: 'draft', label: 'Brouillon', tone: 'bg-slate-100 text-slate-700' },
  { value: 'pending', label: 'En attente de validation', tone: 'bg-amber-100 text-amber-800' },
  { value: 'published', label: 'Publiée', tone: 'bg-emerald-100 text-emerald-800' },
  { value: 'to_review', label: 'À réviser', tone: 'bg-orange-100 text-orange-800' },
  { value: 'disabled', label: 'Désactivée', tone: 'bg-slate-100 text-slate-500' },
  { value: 'archived', label: 'Archivée', tone: 'bg-slate-100 text-slate-500' },
] as const;
export type KnowledgeStatus = (typeof KNOWLEDGE_STATUSES)[number]['value'];
export const KNOWLEDGE_STATUS_VALUES = KNOWLEDGE_STATUSES.map((s) => s.value) as [KnowledgeStatus, ...KnowledgeStatus[]];
export const knowledgeStatusInfo = (s: string) => KNOWLEDGE_STATUSES.find((x) => x.value === s) ?? KNOWLEDGE_STATUSES[0];

/**
 * Nature d'une connaissance. Les natures « sensibles » ne sont jamais publiées sans validation
 * humaine (et, si le réglage l'exige, par une autre personne que l'auteur).
 */
export const KNOWLEDGE_KINDS = [
  { value: 'general', label: 'Information générale', sensitive: false },
  { value: 'procedure', label: 'Démarche sur le site', sensitive: false },
  { value: 'contractual', label: 'Information contractuelle', sensitive: true },
  { value: 'tariff', label: 'Information tarifaire', sensitive: true },
  { value: 'regulatory', label: 'Information réglementaire', sensitive: true },
] as const;
export type KnowledgeKind = (typeof KNOWLEDGE_KINDS)[number]['value'];
export const KNOWLEDGE_KIND_VALUES = KNOWLEDGE_KINDS.map((k) => k.value) as [KnowledgeKind, ...KnowledgeKind[]];
export const isSensitiveKind = (k: string) => KNOWLEDGE_KINDS.find((x) => x.value === k)?.sensitive ?? true;

export const AUDIENCES = [
  { value: 'all', label: 'Site public et espace client' },
  { value: 'public', label: 'Site public uniquement' },
  { value: 'client', label: 'Espace client uniquement (client connecté)' },
] as const;
export type Audience = (typeof AUDIENCES)[number]['value'];
export const AUDIENCE_VALUES = AUDIENCES.map((a) => a.value) as [Audience, ...Audience[]];
export type Channel = 'public' | 'client';
export const audienceAllows = (audience: string, channel: Channel) => audience === 'all' || audience === channel;

/** Ajustement borné : proportion d'avis utiles sur des conversations distinctes, à partir d'un minimum. */
export function computeBoost(helpful: number, unhelpful: number, minFeedback: number, maxBoost: number): number {
  const total = helpful + unhelpful;
  if (total < minFeedback || maxBoost <= 0) return 0;
  return Math.max(-maxBoost, Math.min(maxBoost, Math.round((maxBoost * (helpful - unhelpful)) / total)));
}

/** Une connaissance n'est utilisable automatiquement que publiée et dans sa période de validité. */
export function knowledgeUsable(k: { status: string; validFrom?: string | null; validUntil?: string | null }, today: string): boolean {
  if (k.status !== 'published') return false;
  if (k.validFrom && k.validFrom > today) return false;
  if (k.validUntil && k.validUntil < today) return false;
  return true;
}

/* ───────────── Réglages ───────────── */

export const CHAT_SETTINGS_KEY = 'assistance';

const perms = z.array(z.enum(CHAT_PERMISSION_VALUES)).catch([]);
const words = z.array(z.string().trim().min(1).max(80)).max(200).catch([]);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'] as const;
const DEFAULT_WEEK = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ open: d < 5, from: '09:00', to: '18:00' }));
const daySchema = z.object({ open: z.boolean().catch(false), from: hhmm.catch('09:00'), to: hhmm.catch('18:00') });

export const DEFAULT_TEXTS = {
  welcome: 'Bonjour, je suis l’assistant automatisé du cabinet. Posez votre question : si je ne peux pas y répondre, un conseiller prendra le relais dans cette même conversation.',
  clientWelcome: 'Bonjour {{client.prenom}}, je suis l’assistant automatisé du cabinet. Comment puis-je vous aider ?',
  queueMessage:
    'Votre demande nécessite l’intervention d’un conseiller. L’ensemble de notre échange lui a été transmis. Vous pourrez retrouver sa réponse directement dans cette conversation.',
  outOfHoursMessage: 'Nos conseillers sont actuellement absents. Votre demande est enregistrée et sera traitée dès leur retour.',
  takeoverMessage: '{{conseiller}} a rejoint la conversation.',
  notUnderstood: 'Je ne suis pas certain d’avoir compris. Pouvez-vous reformuler votre question, en précisant par exemple le contrat ou la démarche concernés ?',
  offerHuman: 'Je ne parviens pas à vous répondre avec certitude. Souhaitez-vous qu’un conseiller prenne le relais dans cette conversation ?',
};

/** Expressions par défaut (modifiables dans les paramètres), déjà normalisées. */
export const DEFAULT_PHRASES = {
  requestPhrases: ['conseiller', 'parler a quelqu un', 'un humain', 'une personne', 'un agent', 'interlocuteur', 'etre rappele', 'rappelez moi', 'joindre le cabinet', 'quelqu un du cabinet'],
  complaintPhrases: ['reclamation', 'plainte', 'pas satisfait', 'mecontent', 'inadmissible', 'scandaleux', 'litige', 'mediateur', 'je conteste', 'inacceptable'],
  unhelpfulPhrases: ['ca ne m aide pas', 'ne repond pas a ma question', 'pas ma question', 'vous ne comprenez pas', 'tu ne comprends pas', 'rien a voir', 'pas utile', 'ce n est pas ca'],
  urgentPhrases: ['urgent', 'urgence', 'inondation', 'incendie', 'effondrement', 'dangereux', 'blesse'],
};

export const chatSettingsSchema = z.object({
  rolePermissions: z.object({ editor: perms.default([]), sales: perms.default([]) }).catch({ editor: [], sales: [] }),
  /** Activation par canal : désactivé tant que l'administrateur ne l'active pas. */
  channels: z.object({ public: z.boolean().catch(false), client: z.boolean().catch(false) }).catch({ public: false, client: false }),
  appearance: z
    .object({
      botName: z.string().trim().min(1).max(60).catch('Assistant'),
      welcome: z.string().trim().max(1000).catch(''),
      clientWelcome: z.string().trim().max(1000).catch(''),
      /** Couleur d'accent : uniquement parmi les couleurs de la charte. */
      accent: z.enum(['brand', 'navy']).catch('brand'),
      position: z.enum(['right', 'left']).catch('right'),
      suggestions: z.array(z.string().trim().min(1).max(80)).max(8).catch([]),
      clientSuggestions: z.array(z.string().trim().min(1).max(80)).max(8).catch([]),
    })
    .catch({ botName: 'Assistant', welcome: '', clientWelcome: '', accent: 'brand', position: 'right', suggestions: [], clientSuggestions: [] }),
  /** Seuils de décision (scores internes 0–100, jamais montrés aux clients). */
  thresholds: z
    .object({
      direct: z.coerce.number().int().min(1).max(100).catch(85),
      clarify: z.coerce.number().int().min(1).max(100).catch(60),
      /** Écart minimal entre les deux meilleures intentions pour répondre sans demander. */
      margin: z.coerce.number().int().min(0).max(50).catch(8),
      maxChoices: z.coerce.number().int().min(2).max(5).catch(3),
    })
    .catch({ direct: 85, clarify: 60, margin: 8, maxChoices: 3 }),
  handoff: z
    .object({
      /** Clarifications ou incompréhensions successives avant de proposer (ou déclencher) le transfert. */
      maxClarifications: z.coerce.number().int().min(1).max(10).catch(2),
      maxFailures: z.coerce.number().int().min(1).max(10).catch(2),
      /** true : transfert automatique ; false : le chatbot propose le transfert. */
      autoOnFailures: z.boolean().catch(false),
      enabledReasons: z.array(z.enum(HANDOFF_REASON_VALUES)).catch([...HANDOFF_REASON_VALUES]),
      requestPhrases: words,
      complaintPhrases: words,
      unhelpfulPhrases: words,
      urgentPhrases: words,
      complaintPriority: z.enum(PRIORITY_VALUES).catch('high'),
      queueMessage: z.string().trim().max(1000).catch(''),
      outOfHoursMessage: z.string().trim().max(1000).catch(''),
      takeoverMessage: z.string().trim().max(500).catch(''),
    })
    .catch({
      maxClarifications: 2,
      maxFailures: 2,
      autoOnFailures: false,
      enabledReasons: [...HANDOFF_REASON_VALUES],
      requestPhrases: [],
      complaintPhrases: [],
      unhelpfulPhrases: [],
      urgentPhrases: [],
      complaintPriority: 'high',
      queueMessage: '',
      outOfHoursMessage: '',
      takeoverMessage: '',
    }),
  assignment: z
    .object({
      /** auto : affectation au meilleur candidat ; queue : file commune. */
      mode: z.enum(['auto', 'queue']).catch('auto'),
      preferReferent: z.boolean().catch(true),
      /** Catégorie d'intention → collaborateurs compétents. */
      rules: z.array(z.object({ category: z.string().trim().min(1).max(80), userIds: z.array(z.uuid()).max(50) })).max(50).catch([]),
      /** Adresses prévenues en plus des collaborateurs habilités quand personne n'est affecté. */
      fallbackEmails: z.array(z.email()).max(10).catch([]),
      /** Historique inclus dans l'e-mail au collaborateur : aucun, derniers messages, tout (expurgé). */
      emailHistory: z.enum(['none', 'last', 'full']).catch('last'),
      emailHistoryMessages: z.coerce.number().int().min(1).max(30).catch(6),
      /** Délai cible de prise en charge (minutes) avant escalade ; 0 = pas d'escalade. */
      targetMinutes: z.coerce.number().int().min(0).max(10080).catch(60),
      escalationEmails: z.array(z.email()).max(10).catch([]),
    })
    .catch({ mode: 'auto', preferReferent: true, rules: [], fallbackEmails: [], emailHistory: 'last', emailHistoryMessages: 6, targetMinutes: 60, escalationEmails: [] }),
  hours: z.object({ timezone: z.string().trim().max(60).catch('Europe/Paris'), week: z.array(daySchema).length(7).catch(DEFAULT_WEEK) }).catch({ timezone: 'Europe/Paris', week: DEFAULT_WEEK }),
  learning: z
    .object({
      /** Niveau 1 : ajustement automatique et borné du classement des connaissances. */
      autoBoost: z.boolean().catch(true),
      maxBoost: z.coerce.number().int().min(0).max(15).catch(5),
      /** Avis minimum (conversations distinctes) avant tout ajustement. */
      minFeedback: z.coerce.number().int().min(1).max(100).catch(5),
      /** Ajout automatique d'une formulation confirmée par N conversations distinctes (connaissances non sensibles uniquement). */
      autoVariants: z.boolean().catch(false),
      variantSupport: z.coerce.number().int().min(2).max(50).catch(3),
      /** Validation des connaissances sensibles par une autre personne que l'auteur. */
      fourEyes: z.boolean().catch(true),
    })
    .catch({ autoBoost: true, maxBoost: 5, minFeedback: 5, autoVariants: false, variantSupport: 3, fourEyes: true }),
  conversation: z
    .object({
      /** Réouverture par le client d'une conversation résolue (jours) ; 0 = jamais. */
      reopenDays: z.coerce.number().int().min(0).max(90).catch(7),
      reopenTo: z.enum(['bot', 'human']).catch('human'),
      /** Clôture automatique d'une conversation résolue ou inactive (jours). */
      autoCloseDays: z.coerce.number().int().min(1).max(365).catch(14),
      /** Conservation (jours) : suppression des conversations de visiteurs, effacement du contenu des autres ; 0 = désactivé. */
      retentionDays: z.coerce.number().int().min(0).max(3650).catch(730),
      askSatisfaction: z.boolean().catch(true),
    })
    .catch({ reopenDays: 7, reopenTo: 'human', autoCloseDays: 14, retentionDays: 730, askSatisfaction: true }),
  cannedReplies: z.array(z.object({ title: z.string().trim().min(1).max(80), body: z.string().trim().min(1).max(4000) })).max(100).catch([]),
  signature: z.string().max(1000).catch(''),
});
export type ChatSettings = z.infer<typeof chatSettingsSchema>;

export function parseChatSettings(v: unknown): ChatSettings {
  const s = chatSettingsSchema.parse(v ?? {});
  const h = s.handoff;
  return {
    ...s,
    appearance: { ...s.appearance, welcome: s.appearance.welcome || DEFAULT_TEXTS.welcome, clientWelcome: s.appearance.clientWelcome || DEFAULT_TEXTS.clientWelcome },
    handoff: {
      ...h,
      requestPhrases: h.requestPhrases.length ? h.requestPhrases : DEFAULT_PHRASES.requestPhrases,
      complaintPhrases: h.complaintPhrases.length ? h.complaintPhrases : DEFAULT_PHRASES.complaintPhrases,
      unhelpfulPhrases: h.unhelpfulPhrases.length ? h.unhelpfulPhrases : DEFAULT_PHRASES.unhelpfulPhrases,
      urgentPhrases: h.urgentPhrases.length ? h.urgentPhrases : DEFAULT_PHRASES.urgentPhrases,
      queueMessage: h.queueMessage || DEFAULT_TEXTS.queueMessage,
      outOfHoursMessage: h.outOfHoursMessage || DEFAULT_TEXTS.outOfHoursMessage,
      takeoverMessage: h.takeoverMessage || DEFAULT_TEXTS.takeoverMessage,
    },
  };
}

/** Le service est-il ouvert à cet instant (fuseau des réglages) ? */
export function isOpenAt(hours: ChatSettings['hours'], at: Date): boolean {
  const fmt = (tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = fmt(hours.timezone);
  } catch {
    parts = fmt('Europe/Paris');
  }
  const idx = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.find((p) => p.type === 'weekday')?.value ?? 'Mon');
  const hm = `${parts.find((p) => p.type === 'hour')?.value ?? '00'}:${parts.find((p) => p.type === 'minute')?.value ?? '00'}`;
  const day = hours.week[idx < 0 ? 0 : idx];
  return Boolean(day?.open && hm >= day.from && hm < day.to);
}

/** Libellés lisibles des événements (historique d'une conversation et journal). */
export const EVENT_LABELS: Record<string, string> = {
  conversation_started: 'Conversation ouverte',
  answered: 'Réponse de l’assistant',
  scenario_started: 'Démarche guidée commencée',
  handoff: 'Demande de conseiller',
  assigned: 'Affectation',
  taken_over: 'Prise en charge',
  reassigned: 'Réaffectation',
  released: 'Remise en file',
  state_changed: 'Changement d’état',
  priority_changed: 'Priorité modifiée',
  note_added: 'Note interne',
  customer_replied: 'Réponse du client',
  resolved: 'Marquée résolue',
  closed: 'Clôturée',
  reopened: 'Rouverte',
  auto_closed: 'Clôture automatique',
  bot_reactivated: 'Retour à l’assistant',
  escalated: 'Relance (délai dépassé)',
  notification_sent: 'E-mail interne envoyé',
  notification_failed: 'E-mail interne refusé',
  notification_not_configured: 'E-mail interne non envoyé (service non configuré)',
  notification_skipped: 'E-mail interne sans destinataire',
  notification_rate_limited: 'E-mail interne limité (anti-abus)',
  email_sent: 'E-mail au client accepté par le service d’envoi',
  email_failed: 'E-mail au client refusé',
  visitor_contact: 'Coordonnées laissées',
  satisfaction: 'Avis de satisfaction',
  provider_unavailable: 'Fournisseur indisponible',
  client_request: 'Requête du client (trace)',
  knowledge_status: 'Statut d’une connaissance',
  knowledge_flagged: 'Connaissance signalée',
  learning_boost: 'Classement ajusté (avis)',
  learning_variant_auto: 'Formulation ajoutée automatiquement',
  proposal_created: 'Proposition d’apprentissage',
  proposal_approved: 'Proposition validée',
  proposal_rejected: 'Proposition rejetée',
  scenario_published: 'Scénario publié',
  settings_changed: 'Paramètres modifiés',
};
export const eventLabel = (type: string) => EVENT_LABELS[type] ?? type;
