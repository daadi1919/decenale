/**
 * Moteur de questionnaires : fonctions pures (sans base de données) utilisées par le serveur,
 * par l'aperçu du back-office et par les tests. Il ne contient aucune règle métier :
 * il applique les questions, conditions et validations définies par l'administrateur.
 */
import type {
  AddressValue,
  Condition,
  ConditionGroup,
  EngineContext,
  QuestionDef,
  QuestionnaireDefinition,
  StoredAnswer,
} from './types';

/* ───────────── Conditions ───────────── */

function sourceValue(c: Condition, answers: Record<string, StoredAnswer>, ctx: EngineContext): unknown {
  switch (c.source) {
    case 'answer': {
      const a = answers[c.field];
      return a && !a.skipped ? a.value : undefined;
    }
    case 'contract':
      return ctx.contract ? getPath(ctx.contract, c.field) : undefined;
    case 'product':
      return ctx.productId ?? undefined;
    case 'partner':
      return ctx.partnerId ?? undefined;
  }
}

export function isEmptyValue(v: unknown): boolean {
  if (v === undefined || v === null) return true;
  if (typeof v === 'string') return v.trim() === '';
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'object') return Object.values(v as object).every((x) => isEmptyValue(x));
  return false;
}

const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean) : v === undefined || v === null ? [] : [String(v)];

const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);

function compare(a: unknown, b: unknown): number | null {
  const na = num(a);
  const nb = num(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  // Dates ISO (AAAA-MM-JJ) : comparaison lexicographique.
  if (typeof a === 'string' && typeof b === 'string' && /^\d{4}-\d{2}-\d{2}/.test(a) && /^\d{4}-\d{2}-\d{2}/.test(b)) return a < b ? -1 : a > b ? 1 : 0;
  return null;
}

export function evalCondition(c: Condition, answers: Record<string, StoredAnswer>, ctx: EngineContext): boolean {
  const v = sourceValue(c, answers, ctx);
  switch (c.op) {
    case 'empty':
      return isEmptyValue(v);
    case 'not_empty':
      return !isEmptyValue(v);
    case 'is_true':
      return v === true || v === 'true' || v === 'oui';
    case 'is_false':
      return v === false || v === 'false' || v === 'non';
    case 'eq':
      return Array.isArray(v) ? v.length === 1 && String(v[0]) === String(c.value) : v !== undefined && String(v) === String(c.value);
    case 'neq':
      return !(Array.isArray(v) ? v.length === 1 && String(v[0]) === String(c.value) : v !== undefined && String(v) === String(c.value));
    case 'in':
      return Array.isArray(v) ? v.some((x) => list(c.value).includes(String(x))) : v !== undefined && list(c.value).includes(String(v));
    case 'not_in':
      return Array.isArray(v) ? !v.some((x) => list(c.value).includes(String(x))) : v === undefined || !list(c.value).includes(String(v));
    case 'contains':
      return Array.isArray(v) ? v.map(String).includes(String(c.value)) : typeof v === 'string' && v.toLowerCase().includes(String(c.value ?? '').toLowerCase());
    case 'not_contains':
      return !(Array.isArray(v) ? v.map(String).includes(String(c.value)) : typeof v === 'string' && v.toLowerCase().includes(String(c.value ?? '').toLowerCase()));
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const r = compare(v, c.value);
      if (r === null) return false;
      return c.op === 'gt' ? r > 0 : c.op === 'gte' ? r >= 0 : c.op === 'lt' ? r < 0 : r <= 0;
    }
  }
}

export function evalGroup(g: ConditionGroup | undefined, answers: Record<string, StoredAnswer>, ctx: EngineContext): boolean {
  if (!g || !g.conditions.length) return true;
  return g.mode === 'any' ? g.conditions.some((c) => evalCondition(c, answers, ctx)) : g.conditions.every((c) => evalCondition(c, answers, ctx));
}

/* ───────────── Parcours ───────────── */

export interface EngineState {
  /** Questions visibles, dans l'ordre du parcours. */
  path: string[];
  /** Première question visible sans réponse (null : parcours terminé). */
  current: string | null;
  required: Record<string, boolean>;
  /** Questions obligatoires visibles sans réponse. */
  missing: string[];
  /** Justificatifs demandés par les règles déclenchées. */
  documentRequests: { questionKey: string; label: string }[];
  /** Parcours interrompu par une règle « terminer ». */
  endedAt: string | null;
  answered: number;
}

export function isAnswered(q: QuestionDef, a: StoredAnswer | undefined): boolean {
  if (!a) return false;
  if (a.skipped) return true;
  return !isEmptyValue(a.value) || q.type === 'yes_no';
}

function isVisible(q: QuestionDef, answers: Record<string, StoredAnswer>, ctx: EngineContext): boolean {
  const rules = q.rules ?? [];
  const shows = rules.filter((r) => r.action === 'show');
  if (shows.length && !shows.some((r) => evalGroup(r.when, answers, ctx))) return false;
  if (rules.some((r) => r.action === 'hide' && evalGroup(r.when, answers, ctx))) return false;
  return true;
}

function isRequired(q: QuestionDef, answers: Record<string, StoredAnswer>, ctx: EngineContext): boolean {
  if (q.type === 'info') return false;
  let required = q.required;
  for (const r of q.rules ?? []) {
    if (r.action === 'require' && evalGroup(r.when, answers, ctx)) required = true;
    if (r.action === 'optional' && evalGroup(r.when, answers, ctx)) required = false;
  }
  return required;
}

export function computeState(def: QuestionnaireDefinition, answers: Record<string, StoredAnswer>, ctx: EngineContext = {}): EngineState {
  const qs = def.questions;
  const index = new Map(qs.map((q, i) => [q.key, i]));
  const state: EngineState = { path: [], current: null, required: {}, missing: [], documentRequests: [], endedAt: null, answered: 0 };
  let i = 0;
  let guard = 0;
  while (i < qs.length && guard++ < qs.length * 2) {
    const q = qs[i]!;
    if (!isVisible(q, answers, ctx)) {
      i++;
      continue;
    }
    state.path.push(q.key);
    const req = isRequired(q, answers, ctx);
    state.required[q.key] = req;
    const a = answers[q.key];
    const answered = isAnswered(q, a);
    if (answered) state.answered++;
    if (!answered && state.current === null) state.current = q.key;
    if (req && (!answered || a?.skipped)) state.missing.push(q.key);
    if (!answered) {
      i++;
      continue;
    }
    // Règles appliquées après la réponse : justificatif, fin, saut.
    let next = i + 1;
    let end = false;
    for (const r of q.rules ?? []) {
      if (!evalGroup(r.when, answers, ctx)) continue;
      if (r.action === 'request_document' && r.documentLabel?.trim()) state.documentRequests.push({ questionKey: q.key, label: r.documentLabel.trim() });
      if (r.action === 'end') end = true;
      if (r.action === 'goto' && r.target && (index.get(r.target) ?? -1) > i && next === i + 1) next = index.get(r.target)!;
    }
    if (end) {
      state.endedAt = q.key;
      break;
    }
    i = next;
  }
  return state;
}

/* ───────────── Validation des réponses ───────────── */

export type ValidationResult = { ok: true; value: unknown } | { ok: false; error: string };

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function resolveDate(v: string | undefined, today: string): string | undefined {
  if (!v) return undefined;
  return v === 'today' ? today : v;
}

function isIsoDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/**
 * Valide et normalise une réponse. Pour les types « envoi », la valeur est la liste des
 * identifiants de fichiers, dont l'appartenance est vérifiée côté serveur avant l'appel.
 */
export function validateAnswer(q: QuestionDef, raw: unknown, ctx: EngineContext = {}, today = new Date().toISOString().slice(0, 10)): ValidationResult {
  const v = q.validation ?? {};
  const err = (fallback: string): ValidationResult => ({ ok: false, error: q.errorMessage?.trim() || fallback });
  switch (q.type) {
    case 'info':
    case 'confirmation':
      return raw === true || raw === 'true' ? { ok: true, value: true } : err('Merci de confirmer pour continuer.');
    case 'yes_no':
      if (raw === true || raw === 'true' || raw === 'oui') return { ok: true, value: true };
      if (raw === false || raw === 'false' || raw === 'non') return { ok: true, value: false };
      return err('Répondez par oui ou par non.');
    case 'single_choice': {
      const s = String(raw ?? '');
      return (q.choices ?? []).some((c) => c.value === s) ? { ok: true, value: s } : err('Choisissez une des réponses proposées.');
    }
    case 'multiple_choice': {
      const arr = Array.isArray(raw) ? raw.map(String) : list(raw);
      const allowed = new Set((q.choices ?? []).map((c) => c.value));
      const uniq = [...new Set(arr)];
      if (!uniq.length || uniq.some((x) => !allowed.has(x))) return err('Choisissez au moins une des réponses proposées.');
      if (v.minSelections && uniq.length < v.minSelections) return err(`Choisissez au moins ${v.minSelections} réponses.`);
      if (v.maxSelections && uniq.length > v.maxSelections) return err(`Choisissez au plus ${v.maxSelections} réponses.`);
      return { ok: true, value: uniq };
    }
    case 'short_text':
    case 'long_text': {
      const s = typeof raw === 'string' ? raw.trim() : '';
      const max = v.maxLength ?? (q.type === 'short_text' ? 500 : 10000);
      if (!s) return err('Ce champ est vide.');
      if (v.minLength && s.length < v.minLength) return err(`${v.minLength} caractères minimum.`);
      if (s.length > max) return err(`${max} caractères maximum.`);
      if (v.pattern) {
        let re: RegExp | null = null;
        try {
          re = new RegExp(v.pattern);
        } catch {
          re = null;
        }
        if (re && !re.test(s)) return err('Le format de la réponse n’est pas valide.');
      }
      return { ok: true, value: s };
    }
    case 'date': {
      if (!isIsoDate(raw)) return err('Indiquez une date valide.');
      const min = resolveDate(v.minDate, today);
      const max = resolveDate(v.maxDate, today);
      if (min && raw < min) return err('Cette date est trop ancienne.');
      if (max && raw > max) return err('Cette date est trop lointaine.');
      return { ok: true, value: raw };
    }
    case 'number':
    case 'amount': {
      const s = typeof raw === 'number' ? String(raw) : String(raw ?? '').replace(/\s/g, '').replace(',', '.');
      const n = Number(s);
      if (s === '' || !Number.isFinite(n)) return err('Indiquez un nombre.');
      if (q.type === 'amount' && n < 0) return err('Le montant ne peut pas être négatif.');
      if (v.min !== undefined && n < v.min) return err(`Valeur minimale : ${v.min}.`);
      if (v.max !== undefined && n > v.max) return err(`Valeur maximale : ${v.max}.`);
      return { ok: true, value: q.type === 'amount' ? Math.round(n * 100) / 100 : n };
    }
    case 'email': {
      const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
      return s.length <= 254 && EMAIL_RE.test(s) ? { ok: true, value: s } : err('Indiquez une adresse e-mail valide.');
    }
    case 'phone': {
      const s = typeof raw === 'string' ? raw.trim() : '';
      const compact = s.replace(/[\s.()-]/g, '');
      return /^\+?\d{6,15}$/.test(compact) ? { ok: true, value: compact } : err('Indiquez un numéro de téléphone valide.');
    }
    case 'address': {
      const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<AddressValue>;
      const clean = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
      const a: AddressValue = { line1: clean(o.line1, 200), line2: clean(o.line2, 200) || undefined, postalCode: clean(o.postalCode, 12) || undefined, city: clean(o.city, 120), country: clean(o.country, 80) || undefined };
      if (!a.line1 || !a.city) return err('Indiquez au moins l’adresse et la ville.');
      return { ok: true, value: a };
    }
    case 'contract_select': {
      const s = String(raw ?? '');
      return (ctx.contracts ?? []).some((c) => c.id === s) ? { ok: true, value: s } : err('Choisissez un de vos contrats.');
    }
    case 'file_upload':
    case 'image_upload': {
      const ids = Array.isArray(raw) ? raw.map(String) : [];
      if (!ids.length) return err('Ajoutez au moins un fichier.');
      const max = q.upload?.maxFiles;
      if (max && ids.length > max) return err(`${max} fichier(s) au maximum.`);
      return { ok: true, value: ids };
    }
  }
}

/* ───────────── Affichage ───────────── */

export function formatAnswer(q: QuestionDef, a: StoredAnswer | undefined, ctx: EngineContext = {}, files: Record<string, string> = {}): string {
  if (!a) return '';
  if (a.skipped) return 'Question passée';
  const v = a.value;
  switch (q.type) {
    case 'info':
      return 'Lu';
    case 'confirmation':
      return v === true ? 'Confirmé' : '';
    case 'yes_no':
      return v === true ? 'Oui' : v === false ? 'Non' : '';
    case 'single_choice':
      return q.choices?.find((c) => c.value === v)?.label ?? String(v ?? '');
    case 'multiple_choice':
      return (Array.isArray(v) ? v : []).map((x) => q.choices?.find((c) => c.value === x)?.label ?? String(x)).join(', ');
    case 'date':
      return typeof v === 'string' && isIsoDate(v) ? new Date(`${v}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' }) : '';
    case 'amount':
      return typeof v === 'number' ? v.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }) : '';
    case 'address': {
      const o = (v ?? {}) as AddressValue;
      return [o.line1, o.line2, [o.postalCode, o.city].filter(Boolean).join(' '), o.country].filter(Boolean).join(', ');
    }
    case 'contract_select':
      return ctx.contracts?.find((c) => c.id === v)?.label ?? 'Contrat sélectionné';
    case 'file_upload':
    case 'image_upload':
      return (Array.isArray(v) ? v : []).map((id) => files[String(id)] ?? 'Fichier').join(', ');
    default:
      return v === undefined || v === null ? '' : String(v);
  }
}

/* ───────────── Outils ───────────── */

/** Lecture d'un chemin « a.b[0].c » dans un objet (sans évaluation de code). */
export function getPath(obj: unknown, path: string): unknown {
  if (!path) return obj;
  let cur: unknown = obj;
  for (const part of path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      const n = Number(part);
      cur = Number.isInteger(n) ? cur[n] : undefined;
    } else if (typeof cur === 'object') {
      cur = Object.prototype.hasOwnProperty.call(cur, part) ? (cur as Record<string, unknown>)[part] : undefined;
    } else return undefined;
  }
  return cur;
}

/** Écriture d'un chemin « a.b[0].c » (création des objets et tableaux intermédiaires). */
export function setPath(obj: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  if (!parts.length || parts.some((p) => p === '__proto__' || p === 'constructor' || p === 'prototype')) return;
  let cur: Record<string | number, unknown> = obj;
  parts.forEach((part, i) => {
    const last = i === parts.length - 1;
    const key: string | number = Array.isArray(cur) ? Number(part) : part;
    if (last) {
      cur[key] = value;
      return;
    }
    const nextIsIndex = /^\d+$/.test(parts[i + 1]!);
    if (cur[key] === undefined || cur[key] === null || typeof cur[key] !== 'object') cur[key] = nextIsIndex ? [] : {};
    cur = cur[key] as Record<string | number, unknown>;
  });
}

/** Vérifie la cohérence d'une définition avant publication. */
export function checkDefinition(def: QuestionnaireDefinition): string[] {
  const errors: string[] = [];
  const keys = new Set<string>();
  const order = new Map(def.questions.map((q, i) => [q.key, i]));
  if (!def.questions.length) errors.push('Le questionnaire ne contient aucune question.');
  def.questions.forEach((q, i) => {
    const name = `Question ${i + 1} (${q.key})`;
    if (!/^[a-z0-9_]{1,60}$/.test(q.key)) errors.push(`${name} : identifiant invalide (minuscules, chiffres et _).`);
    if (keys.has(q.key)) errors.push(`${name} : identifiant en double.`);
    keys.add(q.key);
    if (!q.label.trim()) errors.push(`${name} : libellé manquant.`);
    if ((q.type === 'single_choice' || q.type === 'multiple_choice') && !(q.choices ?? []).length) errors.push(`${name} : aucun choix de réponse.`);
    const vals = (q.choices ?? []).map((c) => c.value);
    if (new Set(vals).size !== vals.length) errors.push(`${name} : valeurs de choix en double.`);
    for (const r of q.rules ?? []) {
      const after = r.action === 'goto' || r.action === 'end' || r.action === 'request_document';
      if (r.action === 'goto' && !(r.target && (order.get(r.target) ?? -1) > i)) errors.push(`${name} : la règle « passer à » doit viser une question placée après.`);
      if (r.action === 'request_document' && !r.documentLabel?.trim()) errors.push(`${name} : libellé du justificatif manquant.`);
      for (const c of r.when.conditions) {
        if (c.source !== 'answer') continue;
        const pos = order.get(c.field);
        if (pos === undefined || pos > i || (pos === i && !after)) errors.push(`${name} : une condition porte sur « ${c.field} », qui n’est pas une question précédente.`);
      }
    }
  });
  return errors;
}
