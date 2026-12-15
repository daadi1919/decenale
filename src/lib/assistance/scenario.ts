/**
 * Moteur de scénarios conversationnels (fichier pur) : définition validée, exécution pas à pas,
 * validation des saisies, conditions et branchements. Les appels de services et les transferts
 * sont renvoyés comme « effets » au serveur, qui les exécute puis reprend le scénario : le moteur
 * ne fait lui-même aucun accès à la base ni au réseau.
 * Une conversation reste liée à la version publiée au moment où le scénario a démarré.
 */
import { z } from 'zod';
import { normalize } from './nlu';

export const STEP_TYPES = [
  { value: 'message', label: 'Message informatif', interactive: false },
  { value: 'text', label: 'Question libre', interactive: true },
  { value: 'single', label: 'Choix unique', interactive: true },
  { value: 'multiple', label: 'Choix multiple', interactive: true },
  { value: 'yesno', label: 'Oui / non', interactive: true },
  { value: 'date', label: 'Date', interactive: true },
  { value: 'number', label: 'Nombre', interactive: true },
  { value: 'amount', label: 'Montant', interactive: true },
  { value: 'address', label: 'Adresse', interactive: true },
  { value: 'email', label: 'Adresse e-mail', interactive: true },
  { value: 'phone', label: 'Téléphone', interactive: true },
  { value: 'contract', label: 'Sélection d’un contrat', interactive: true },
  { value: 'claim', label: 'Sélection d’un dossier de sinistre', interactive: true },
  { value: 'upload', label: 'Téléversement de documents', interactive: true },
  { value: 'photos', label: 'Téléversement de photographies', interactive: true },
  { value: 'confirm', label: 'Validation des informations (récapitulatif)', interactive: true },
  { value: 'condition', label: 'Condition logique / branchement', interactive: false },
  { value: 'service', label: 'Appel d’un service métier autorisé', interactive: false },
  { value: 'provider', label: 'Capacité d’un fournisseur d’assurance', interactive: false },
  { value: 'handoff', label: 'Transfert vers un collaborateur', interactive: false },
  { value: 'end', label: 'Fin du scénario', interactive: false },
] as const;
export type StepType = (typeof STEP_TYPES)[number]['value'];
const STEP_TYPE_VALUES = STEP_TYPES.map((s) => s.value) as [StepType, ...StepType[]];

/** Services métier autorisés (liste fermée, exécutés côté serveur avec les droits du client). */
export const SCENARIO_SERVICES = [
  { value: 'claims.start_declaration', label: 'Ouvrir la déclaration de sinistre (module existant) pour le contrat choisi', auth: true },
  { value: 'contracts.summary', label: 'Résumé des contrats du client', auth: true },
  { value: 'claims.summary', label: 'Résumé des sinistres du client', auth: true },
  { value: 'attestations.summary', label: 'Attestations disponibles', auth: true },
  { value: 'quote.link', label: 'Lien vers la demande de devis du site', auth: false },
  { value: 'contact.save', label: 'Enregistrer les coordonnées saisies sur la conversation', auth: false },
] as const;
export type ScenarioService = (typeof SCENARIO_SERVICES)[number]['value'];
const SERVICE_VALUES = SCENARIO_SERVICES.map((s) => s.value) as [ScenarioService, ...ScenarioService[]];

/** Opérations fournisseur que l'étape « capacité » peut vérifier (couche multifournisseur existante). */
export const PROVIDER_OPERATIONS = ['submit_claim', 'get_claim', 'list_contracts', 'list_contract_documents', 'send_claim_message', 'upload_claim_file'] as const;

const id = z.string().trim().regex(/^[a-z0-9_-]{1,40}$/, 'Identifiant : lettres minuscules, chiffres, - ou _');
const ruleSchema = z.object({
  var: z.string().trim().min(1).max(60),
  op: z.enum(['eq', 'neq', 'gt', 'lt', 'contains', 'empty', 'not_empty']),
  value: z.string().max(200).default(''),
});

export const stepSchema = z.object({
  id,
  type: z.enum(STEP_TYPE_VALUES),
  /** Texte affiché (question ou message) ; accepte {{reponse.cle}} et les variables autorisées. */
  text: z.string().max(2000).default(''),
  /** Clé de la réponse enregistrée. */
  key: z.string().trim().max(40).default(''),
  required: z.boolean().default(true),
  options: z.array(z.object({ value: z.string().trim().min(1).max(80), label: z.string().trim().min(1).max(120), next: z.string().max(40).default('') })).max(20).default([]),
  next: z.string().max(40).default(''),
  /** Contrainte de date : passée ou future. */
  constraint: z.enum(['', 'past', 'future']).default(''),
  min: z.number().optional(),
  max: z.number().optional(),
  maxFiles: z.number().int().min(1).max(20).default(5),
  /** Condition : règles combinées ; « then » si vraies, « else » sinon. */
  match: z.enum(['all', 'any']).default('all'),
  rules: z.array(ruleSchema).max(10).default([]),
  then: z.string().max(40).default(''),
  else: z.string().max(40).default(''),
  /** Service ou opération fournisseur. */
  service: z.enum(SERVICE_VALUES).optional(),
  operation: z.enum(PROVIDER_OPERATIONS).optional(),
  /** Étape suivie si l'appel échoue ou si le fournisseur ne propose pas l'opération. */
  onFailure: z.string().max(40).default(''),
  /** Confirmation refusée : étape à reprendre. */
  onReject: z.string().max(40).default(''),
  /** Transfert : motif et priorité. */
  reason: z.string().max(200).default(''),
  priority: z.enum(['', 'low', 'normal', 'high', 'urgent']).default(''),
});
export type Step = z.infer<typeof stepSchema>;

export const definitionSchema = z.object({
  steps: z.array(stepSchema).min(1).max(80),
});
export type ScenarioDefinition = z.infer<typeof definitionSchema>;

/** Vérifie la cohérence d'une définition (références d'étapes, options, services). */
export function validateDefinition(raw: unknown): { ok: true; def: ScenarioDefinition } | { ok: false; errors: string[] } {
  const parsed = definitionSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join('.')} : ${i.message}`).slice(0, 20) };
  const def = parsed.data;
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const s of def.steps) {
    if (ids.has(s.id)) errors.push(`Étape « ${s.id} » en double.`);
    ids.add(s.id);
  }
  const ref = (s: Step, target: string, what: string) => target && !ids.has(target) && errors.push(`Étape « ${s.id} » : ${what} « ${target} » inconnue.`);
  const keys = new Set<string>();
  for (const s of def.steps) {
    ref(s, s.next, 'étape suivante');
    ref(s, s.then, 'étape « alors »');
    ref(s, s.else, 'étape « sinon »');
    ref(s, s.onFailure, 'étape en cas d’échec');
    ref(s, s.onReject, 'étape en cas de refus');
    s.options.forEach((o) => ref(s, o.next, 'étape de l’option'));
    const info = STEP_TYPES.find((t) => t.value === s.type)!;
    if (info.interactive && s.type !== 'confirm' && !s.key) errors.push(`Étape « ${s.id} » : une clé de réponse est requise.`);
    if (s.key) keys.add(s.key);
    if ((s.type === 'single' || s.type === 'multiple') && s.options.length < 2) errors.push(`Étape « ${s.id} » : au moins deux options.`);
    if (s.type === 'service' && !s.service) errors.push(`Étape « ${s.id} » : service à choisir.`);
    if (s.type === 'provider' && !s.operation) errors.push(`Étape « ${s.id} » : opération à choisir.`);
    if (s.type === 'condition' && (!s.rules.length || !s.then)) errors.push(`Étape « ${s.id} » : règles et étape « alors » requises.`);
    if (s.type === 'message' && !s.text.trim()) errors.push(`Étape « ${s.id} » : texte requis.`);
  }
  return errors.length ? { ok: false, errors } : { ok: true, def };
}

/** Le scénario utilise-t-il des données réservées aux clients connectés ? */
export function requiresAuth(def: ScenarioDefinition): boolean {
  return def.steps.some(
    (s) => s.type === 'contract' || s.type === 'claim' || s.type === 'upload' || s.type === 'photos' || s.type === 'provider' || (s.type === 'service' && SCENARIO_SERVICES.find((x) => x.value === s.service)?.auth),
  );
}

/* ───────────── Exécution ───────────── */

export interface RunState {
  scenarioId: string;
  versionId: string;
  title: string;
  stepId: string | null;
  answers: Record<string, unknown>;
  /** Libellés lisibles des réponses (récapitulatif). */
  display: Record<string, string>;
  status: 'running' | 'waiting_input' | 'waiting_service' | 'done' | 'handoff' | 'cancelled';
  updatedAt: string;
}

export interface Choice {
  value: string;
  label: string;
}
export interface PromptInput {
  type: StepType;
  options?: Choice[];
  multiple?: boolean;
  required: boolean;
  maxFiles?: number;
  placeholder?: string;
}
export interface Output {
  text: string;
  input?: PromptInput;
}
export type Effect =
  | { type: 'service'; service: ScenarioService; stepId: string; key: string }
  | { type: 'provider'; operation: string; stepId: string; key: string }
  | { type: 'handoff'; reason: string; priority: string }
  | { type: 'end' };

export interface RunContext {
  /** Contrats et dossiers du client (fournis par le serveur, jamais ceux d'un autre client). */
  contracts?: Choice[];
  claims?: Choice[];
  today: string;
}

export type RunEvent =
  | { type: 'start' }
  | { type: 'input'; value: string | string[] }
  | { type: 'files'; count: number }
  | { type: 'service_result'; ok: boolean; value?: unknown; display?: string; text?: string }
  | { type: 'cancel' };

export interface RunResult {
  state: RunState;
  outputs: Output[];
  effect?: Effect;
  /** Message d'erreur de saisie (la même question est reposée). */
  error?: string;
}

const MAX_AUTO_STEPS = 40;

export function startState(scenarioId: string, versionId: string, title: string, def: ScenarioDefinition, now: string): RunState {
  return { scenarioId, versionId, title, stepId: def.steps[0]!.id, answers: {}, display: {}, status: 'running', updatedAt: now };
}

function stepById(def: ScenarioDefinition, sid: string | null): Step | null {
  return def.steps.find((s) => s.id === sid) ?? null;
}
function following(def: ScenarioDefinition, s: Step): string | null {
  if (s.next) return s.next;
  const i = def.steps.findIndex((x) => x.id === s.id);
  return def.steps[i + 1]?.id ?? null;
}

/** Remplace {{reponse.cle}} par la réponse lisible ; les autres variables sont laissées au serveur. */
export function interpolate(text: string, state: RunState): string {
  return text.replace(/\{\{\s*reponse\.([\w-]+)\s*\}\}/g, (_, k: string) => state.display[k] ?? String(state.answers[k] ?? ''));
}

function optionsFor(s: Step, ctx: RunContext): Choice[] {
  if (s.type === 'contract') return ctx.contracts ?? [];
  if (s.type === 'claim') return ctx.claims ?? [];
  if (s.type === 'yesno') return [
    { value: 'oui', label: 'Oui' },
    { value: 'non', label: 'Non' },
  ];
  return s.options.map((o) => ({ value: o.value, label: o.label }));
}

function prompt(s: Step, state: RunState, ctx: RunContext, def: ScenarioDefinition): Output {
  if (s.type === 'confirm') {
    const lines = def.steps.filter((x) => x.key && x.key in state.display).map((x) => `• ${x.text.split('\n')[0]!.replace(/\s*\?$/, '').slice(0, 80)} : ${state.display[x.key]}`);
    return {
      text: [interpolate(s.text || 'Voici le récapitulatif de vos réponses. Les informations sont-elles exactes ?', state), ...lines].join('\n'),
      input: { type: 'confirm', options: [
        { value: 'oui', label: 'Je confirme' },
        { value: 'non', label: 'Je corrige' },
      ], required: true },
    };
  }
  const options = optionsFor(s, ctx);
  const input: PromptInput = { type: s.type, required: s.required };
  if (options.length) input.options = options;
  if (s.type === 'multiple') input.multiple = true;
  if (s.type === 'upload' || s.type === 'photos') input.maxFiles = s.maxFiles;
  if (s.type === 'date') input.placeholder = 'jj/mm/aaaa';
  if (s.type === 'amount') input.placeholder = 'Montant en euros';
  return { text: interpolate(s.text, state), input };
}

function evalRule(r: z.infer<typeof ruleSchema>, answers: Record<string, unknown>): boolean {
  const raw = answers[r.var];
  const v = Array.isArray(raw) ? raw.map(String) : raw === undefined || raw === null ? '' : String(raw);
  const n = (x: string) => normalize(x);
  switch (r.op) {
    case 'empty':
      return Array.isArray(v) ? v.length === 0 : v === '';
    case 'not_empty':
      return Array.isArray(v) ? v.length > 0 : v !== '';
    case 'eq':
      return Array.isArray(v) ? v.map(n).includes(n(r.value)) : n(v) === n(r.value);
    case 'neq':
      return Array.isArray(v) ? !v.map(n).includes(n(r.value)) : n(v) !== n(r.value);
    case 'contains':
      return Array.isArray(v) ? v.some((x) => n(x).includes(n(r.value))) : n(v).includes(n(r.value));
    case 'gt':
      return Number(v) > Number(r.value);
    case 'lt':
      return Number(v) < Number(r.value);
  }
}

export function evaluateCondition(s: Pick<Step, 'rules' | 'match'>, answers: Record<string, unknown>): boolean {
  if (!s.rules.length) return true;
  return s.match === 'any' ? s.rules.some((r) => evalRule(r, answers)) : s.rules.every((r) => evalRule(r, answers));
}

/** Valide une saisie selon le type d'étape ; renvoie la valeur normalisée et son libellé lisible. */
export function parseInput(s: Step, raw: string | string[], ctx: RunContext): { ok: true; value: unknown; display: string } | { ok: false; error: string } {
  const text = Array.isArray(raw) ? raw.join(', ') : raw.trim();
  const skip = !text || /^(passer|ignorer|aucun|aucune|je ne sais pas)$/i.test(text);
  if (skip && !s.required && !['single', 'yesno', 'confirm'].includes(s.type)) return { ok: true, value: null, display: 'Non renseigné' };
  if (!text) return { ok: false, error: 'Une réponse est nécessaire pour continuer.' };
  const pick = (choices: Choice[], value: string) => {
    const nv = normalize(value);
    return choices.find((c) => normalize(c.value) === nv || normalize(c.label) === nv) ?? (/^\d+$/.test(nv) ? choices[Number(nv) - 1] : undefined);
  };
  switch (s.type) {
    case 'text':
      return text.length > 2000 ? { ok: false, error: 'Réponse trop longue (2 000 caractères au plus).' } : { ok: true, value: text, display: text.slice(0, 200) };
    case 'address':
      return text.length < 6 ? { ok: false, error: 'Indiquez une adresse complète (numéro, voie, code postal, ville).' } : { ok: true, value: text.slice(0, 500), display: text.slice(0, 200) };
    case 'single':
    case 'contract':
    case 'claim': {
      const c = pick(optionsFor(s, ctx), text);
      return c ? { ok: true, value: c.value, display: c.label } : { ok: false, error: 'Choisissez l’une des propositions.' };
    }
    case 'yesno':
    case 'confirm': {
      const n = normalize(text);
      if (/^(oui|o|yes|ok|je confirme|confirme|exact|d accord)$/.test(n)) return { ok: true, value: 'oui', display: 'Oui' };
      if (/^(non|n|no|je corrige|corriger|modifier)$/.test(n)) return { ok: true, value: 'non', display: 'Non' };
      return { ok: false, error: 'Répondez par oui ou par non.' };
    }
    case 'multiple': {
      const items = Array.isArray(raw) ? raw : raw.split(/[,;]+/);
      const picked = items.map((x) => pick(optionsFor(s, ctx), x.trim())).filter((x): x is Choice => Boolean(x));
      if (!picked.length) return { ok: false, error: 'Choisissez au moins une proposition.' };
      return { ok: true, value: [...new Set(picked.map((p) => p.value))], display: [...new Set(picked.map((p) => p.label))].join(', ') };
    }
    case 'date': {
      const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text) ?? null;
      const iso = m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
      const d = iso ? new Date(`${iso}T00:00:00Z`) : null;
      if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) return { ok: false, error: 'Indiquez une date valide (jj/mm/aaaa).' };
      if (s.constraint === 'past' && iso > ctx.today) return { ok: false, error: 'La date ne peut pas être dans le futur.' };
      if (s.constraint === 'future' && iso < ctx.today) return { ok: false, error: 'La date ne peut pas être passée.' };
      return { ok: true, value: iso, display: `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` };
    }
    case 'number':
    case 'amount': {
      const num = Number(text.replace(/[€\s]/g, '').replace(',', '.'));
      if (!Number.isFinite(num)) return { ok: false, error: s.type === 'amount' ? 'Indiquez un montant en euros (ex. 1 500).' : 'Indiquez un nombre.' };
      if (s.type === 'amount' && num < 0) return { ok: false, error: 'Le montant ne peut pas être négatif.' };
      if (s.min !== undefined && num < s.min) return { ok: false, error: `Valeur minimale : ${s.min}.` };
      if (s.max !== undefined && num > s.max) return { ok: false, error: `Valeur maximale : ${s.max}.` };
      const value = s.type === 'amount' ? Math.round(num * 100) / 100 : num;
      return { ok: true, value, display: s.type === 'amount' ? `${value.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} €` : String(value) };
    }
    case 'email':
      return /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(text) && text.length <= 254 ? { ok: true, value: text.toLowerCase(), display: text.toLowerCase() } : { ok: false, error: 'Adresse e-mail invalide.' };
    case 'phone': {
      const digits = text.replace(/[\s.-]/g, '');
      return /^(?:\+33|0033|0)[1-9]\d{8}$/.test(digits) || /^\+\d{8,15}$/.test(digits) ? { ok: true, value: digits, display: text } : { ok: false, error: 'Numéro de téléphone invalide.' };
    }
    default:
      return { ok: false, error: 'Saisie non attendue.' };
  }
}

/**
 * Fait avancer le scénario à partir d'un événement. S'arrête sur une question (attente d'une
 * saisie), un effet (service, capacité fournisseur, transfert) ou la fin.
 */
export function advance(def: ScenarioDefinition, prev: RunState, event: RunEvent, ctx: RunContext, now: string): RunResult {
  const state: RunState = { ...prev, answers: { ...prev.answers }, display: { ...prev.display }, updatedAt: now };
  const outputs: Output[] = [];
  if (event.type === 'cancel') return { state: { ...state, status: 'cancelled', stepId: null }, outputs: [{ text: 'D’accord, j’arrête cette démarche. Les informations déjà saisies sont conservées dans la conversation.' }] };

  let current = stepById(def, state.stepId);
  // 1. Traiter l'événement sur l'étape en attente.
  if (current && (state.status === 'waiting_input' || state.status === 'waiting_service')) {
    if (state.status === 'waiting_service') {
      if (event.type !== 'service_result') return { state, outputs: [], error: 'Traitement en cours.' };
      if (event.text) outputs.push({ text: event.text });
      if (current.key && event.ok) {
        state.answers[current.key] = event.value ?? true;
        if (event.display) state.display[current.key] = event.display;
      }
      state.stepId = event.ok ? following(def, current) : current.onFailure || following(def, current);
    } else if (current.type === 'upload' || current.type === 'photos') {
      if (event.type === 'files' && event.count > 0) {
        const prevCount = Number(state.answers[current.key] ?? 0);
        state.answers[current.key] = prevCount + event.count;
        state.display[current.key] = `${prevCount + event.count} fichier(s)`;
        state.stepId = following(def, current);
      } else if (event.type === 'input' && !current.required && /^(passer|ignorer|aucun|non|plus tard)$/i.test(String(event.value).trim())) {
        state.answers[current.key] = 0;
        state.display[current.key] = 'Aucun fichier';
        state.stepId = following(def, current);
      } else return { state, outputs: [prompt(current, state, ctx, def)], error: current.required ? 'Ajoutez au moins un fichier pour continuer.' : 'Ajoutez un fichier ou répondez « passer ».' };
    } else {
      if (event.type !== 'input') return { state, outputs: [prompt(current, state, ctx, def)] };
      const parsed = parseInput(current, event.value, ctx);
      if (!parsed.ok) return { state, outputs: [prompt(current, state, ctx, def)], error: parsed.error };
      if (current.type === 'confirm') {
        if (parsed.value === 'non') {
          const firstInput = def.steps.find((x) => STEP_TYPES.find((t) => t.value === x.type)?.interactive && x.type !== 'confirm');
          state.stepId = current.onReject || firstInput?.id || null;
          outputs.push({ text: 'Reprenons les informations à corriger.' });
        } else state.stepId = following(def, current);
      } else {
        if (current.key) {
          state.answers[current.key] = parsed.value;
          state.display[current.key] = parsed.display;
        }
        const opt = current.type === 'single' ? current.options.find((o) => o.value === parsed.value) : undefined;
        state.stepId = opt?.next || following(def, current);
      }
    }
    state.status = 'running';
    current = stepById(def, state.stepId);
  }

  // 2. Dérouler les étapes automatiques jusqu'à la prochaine attente.
  for (let i = 0; i < MAX_AUTO_STEPS; i++) {
    if (!current) {
      state.status = 'done';
      state.stepId = null;
      return { state, outputs, effect: { type: 'end' } };
    }
    switch (current.type) {
      case 'message':
        outputs.push({ text: interpolate(current.text, state) });
        state.stepId = following(def, current);
        break;
      case 'condition':
        state.stepId = evaluateCondition(current, state.answers) ? current.then : current.else || following(def, current);
        break;
      case 'service':
        if (current.text) outputs.push({ text: interpolate(current.text, state) });
        state.status = 'waiting_service';
        return { state, outputs, effect: { type: 'service', service: current.service!, stepId: current.id, key: current.key } };
      case 'provider':
        state.status = 'waiting_service';
        return { state, outputs, effect: { type: 'provider', operation: current.operation!, stepId: current.id, key: current.key } };
      case 'handoff':
        if (current.text) outputs.push({ text: interpolate(current.text, state) });
        state.status = 'handoff';
        state.stepId = null;
        return { state, outputs, effect: { type: 'handoff', reason: current.reason, priority: current.priority } };
      case 'end':
        if (current.text) outputs.push({ text: interpolate(current.text, state) });
        state.status = 'done';
        state.stepId = null;
        return { state, outputs, effect: { type: 'end' } };
      default: {
        const p = prompt(current, state, ctx, def);
        if ((current.type === 'contract' || current.type === 'claim') && !p.input?.options?.length) {
          // Aucun contrat / dossier : on suit la branche d'échec ou l'on passe la main.
          outputs.push({ text: current.type === 'contract' ? 'Je ne trouve aucun contrat rattaché à votre espace.' : 'Je ne trouve aucun dossier de sinistre dans votre espace.' });
          if (current.onFailure) {
            state.stepId = current.onFailure;
            break;
          }
          state.status = 'handoff';
          state.stepId = null;
          return { state, outputs, effect: { type: 'handoff', reason: 'Aucun contrat ou dossier disponible pour poursuivre', priority: '' } };
        }
        outputs.push(p);
        state.status = 'waiting_input';
        return { state, outputs };
      }
    }
    current = stepById(def, state.stepId);
  }
  // Boucle trop longue : définition incohérente, la main passe à un conseiller.
  state.status = 'handoff';
  state.stepId = null;
  return { state, outputs, effect: { type: 'handoff', reason: 'Scénario interrompu (enchaînement d’étapes trop long)', priority: '' } };
}

/** Reprend l'affichage de l'étape en attente (reprise après déconnexion). */
export function currentPrompt(def: ScenarioDefinition, state: RunState, ctx: RunContext): Output | null {
  const s = stepById(def, state.stepId);
  return s && state.status === 'waiting_input' ? prompt(s, state, ctx, def) : null;
}
