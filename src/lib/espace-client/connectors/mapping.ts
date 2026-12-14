/**
 * Correspondances entre les données internes et les champs d'une API partenaire.
 * Fonctions pures : seuls les champs saisis par l'administrateur (à partir de la documentation
 * du partenaire) sont produits ; aucun champ n'est ajouté par le code.
 */
import { evalGroup, getPath, isEmptyValue, setPath } from '../questionnaire/engine';
import type { ConditionGroup, StoredAnswer } from '../questionnaire/types';

export const MAPPING_SOURCES = [
  { value: 'answer', label: 'Réponse au questionnaire (clé de question)' },
  { value: 'claim', label: 'Déclaration (reference, occurredOn, summary, location, estimatedAmount, validatedAt, idempotencyKey)' },
  { value: 'contract', label: 'Contrat (externalId, number, insurerName, productLabel, effectiveDate, expiryDate…)' },
  { value: 'client', label: 'Client (email, firstName, lastName, phone, externalId)' },
  { value: 'company', label: 'Entreprise (name, siren, siret, address, postalCode, city, externalId)' },
  { value: 'message', label: 'Message ou fichier (body, filename, contentType, title)' },
  { value: 'constant', label: 'Valeur fixe (saisie dans « champ source »)' },
] as const;
export type MappingSource = (typeof MAPPING_SOURCES)[number]['value'];

export const MAPPING_TYPES = ['string', 'number', 'integer', 'boolean', 'date', 'datetime', 'array', 'raw'] as const;
export type MappingType = (typeof MAPPING_TYPES)[number];

export const DATE_FORMATS = ['YYYY-MM-DD', 'DD/MM/YYYY', 'YYYYMMDD', 'ISO'] as const;

export interface MappingTransform {
  kind?: 'none' | 'upper' | 'lower' | 'trim' | 'map' | 'join';
  /** Table de valeurs (kind = map) : valeur interne → valeur attendue par l'API. */
  map?: Record<string, string>;
  separator?: string;
}

export interface FieldMapping {
  source: MappingSource | string;
  sourceField: string;
  apiField: string;
  dataType: MappingType | string;
  format?: string | null;
  transform?: MappingTransform | Record<string, unknown>;
  required: boolean;
  condition?: ConditionGroup | Record<string, unknown> | null;
}

export interface MappingSources {
  answers: Record<string, StoredAnswer>;
  claim?: Record<string, unknown>;
  contract?: Record<string, unknown> | null;
  client?: Record<string, unknown>;
  company?: Record<string, unknown> | null;
  message?: Record<string, unknown>;
}

function readSource(m: FieldMapping, s: MappingSources): unknown {
  switch (m.source) {
    case 'answer': {
      const a = s.answers[m.sourceField];
      return a && !a.skipped ? a.value : undefined;
    }
    case 'claim':
      return getPath(s.claim ?? {}, m.sourceField);
    case 'contract':
      return getPath(s.contract ?? {}, m.sourceField);
    case 'client':
      return getPath(s.client ?? {}, m.sourceField);
    case 'company':
      return getPath(s.company ?? {}, m.sourceField);
    case 'message':
      return getPath(s.message ?? {}, m.sourceField);
    case 'constant':
      return m.sourceField;
    default:
      return undefined;
  }
}

function formatDate(v: unknown, format: string | null | undefined, withTime: boolean): string | undefined {
  const s = v instanceof Date ? v.toISOString() : typeof v === 'string' ? v : undefined;
  if (!s) return undefined;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00Z` : s);
  if (Number.isNaN(d.getTime())) return undefined;
  if (withTime || format === 'ISO') return d.toISOString();
  const iso = d.toISOString().slice(0, 10);
  const [y, mo, da] = iso.split('-');
  switch (format) {
    case 'DD/MM/YYYY':
      return `${da}/${mo}/${y}`;
    case 'YYYYMMDD':
      return `${y}${mo}${da}`;
    default:
      return iso;
  }
}

function applyTransform(v: unknown, t: MappingTransform | undefined): unknown {
  if (!t || !t.kind || t.kind === 'none') return v;
  const each = (fn: (x: string) => unknown) => (Array.isArray(v) ? v.map((x) => fn(String(x))) : typeof v === 'string' ? fn(v) : v);
  switch (t.kind) {
    case 'upper':
      return each((x) => x.toUpperCase());
    case 'lower':
      return each((x) => x.toLowerCase());
    case 'trim':
      return each((x) => x.trim());
    case 'map':
      return each((x) => (t.map && Object.prototype.hasOwnProperty.call(t.map, x) ? t.map[x] : x));
    case 'join':
      return Array.isArray(v) ? v.map(String).join(t.separator ?? ',') : v;
  }
}

export function castValue(v: unknown, type: string, format?: string | null): unknown {
  if (v === undefined || v === null) return undefined;
  switch (type) {
    case 'string':
      if (typeof v === 'object') return Array.isArray(v) ? v.map(String).join(', ') : JSON.stringify(v);
      return String(v);
    case 'number': {
      const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
      return Number.isFinite(n) ? n : undefined;
    }
    case 'integer': {
      const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
      return Number.isFinite(n) ? Math.round(n) : undefined;
    }
    case 'boolean':
      return v === true || v === 'true' || v === 1 || v === '1' ? true : v === false || v === 'false' || v === 0 || v === '0' ? false : undefined;
    case 'date':
      return formatDate(v, format, false);
    case 'datetime':
      return formatDate(v, format, true);
    case 'array':
      return Array.isArray(v) ? v : [v];
    default:
      return v;
  }
}

export interface PayloadResult {
  payload: Record<string, unknown>;
  /** Champs obligatoires sans valeur : la transmission n'est pas tentée. */
  missing: string[];
}

export function buildPayload(mappings: FieldMapping[], sources: MappingSources): PayloadResult {
  const payload: Record<string, unknown> = {};
  const missing: string[] = [];
  const ctx = { contract: sources.contract ?? null };
  for (const m of mappings) {
    if (!m.apiField.trim()) continue;
    if (m.condition && (m.condition as ConditionGroup).conditions?.length && !evalGroup(m.condition as ConditionGroup, sources.answers, ctx)) continue;
    const raw = applyTransform(readSource(m, sources), (m.transform ?? {}) as MappingTransform);
    const value = castValue(raw, m.dataType, m.format);
    if (value === undefined || isEmptyValue(value)) {
      if (m.required) missing.push(m.apiField);
      continue;
    }
    setPath(payload, m.apiField, value);
  }
  return { payload, missing };
}
