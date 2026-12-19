/**
 * Import : détection de la ligne d'en-têtes, correspondance automatique des colonnes (alias, puis
 * contenu des cellules) et transformation d'une ligne en contact normalisé. Fichier pur.
 * Aucune hypothèse sur l'ordre ou la présence des colonnes : tout passe par la correspondance.
 */
import { CONSENT_VALUES, CONTACT_FIELDS, type ConsentStatus } from './config';
import { isValidEmail, normalizeEmail, normalizeHeader } from './text';

export const IGNORE = '';

const ALIASES = new Map<string, string>();
for (const f of CONTACT_FIELDS) for (const a of [f.key.toLowerCase(), normalizeHeader(f.label), ...f.aliases]) if (!ALIASES.has(normalizeHeader(a))) ALIASES.set(normalizeHeader(a), f.key);

/** Champ reconnu d'après l'en-tête seul (correspondance exacte, puis partielle prudente). */
export function fieldForHeader(header: string, custom: { key: string; label: string }[] = []): string | null {
  const h = normalizeHeader(header);
  if (!h) return null;
  for (const c of custom) if (normalizeHeader(c.label) === h || normalizeHeader(c.key) === h) return `custom:${c.key}`;
  const exact = ALIASES.get(h);
  if (exact) return exact;
  const words = h.split(' ');
  // « E-mail du dirigeant », « Téléphone portable », « Code postal siège »…
  if (words.some((w) => ['email', 'mail', 'courriel', 'mel'].includes(w)) || h.includes('e mail')) return 'email';
  if (words.some((w) => ['siret'].includes(w))) return 'siret';
  if (words.some((w) => ['siren'].includes(w))) return 'siren';
  if (h.includes('code postal') || words.includes('cp') || words.includes('zip')) return 'postalCode';
  if (words.some((w) => ['telephone', 'tel', 'phone', 'mobile', 'portable', 'gsm'].includes(w))) return 'phone';
  if (words.some((w) => ['naf', 'ape'].includes(w))) return 'nafCode';
  if (h.includes('raison sociale') || words.includes('societe') || words.includes('entreprise') || words.includes('company')) return 'companyName';
  if (words.includes('prenom')) return 'firstName';
  if (words.includes('ville') || words.includes('commune')) return 'city';
  return null;
}

const looks = {
  email: (v: string) => isValidEmail(v),
  siret: (v: string) => /^\d{14}$/.test(v.replace(/\s/g, '')),
  siren: (v: string) => /^\d{9}$/.test(v.replace(/\s/g, '')),
  postalCode: (v: string) => /^(\d{5}|\d{4})$/.test(v.trim()),
  phone: (v: string) => /^(\+33\s?|0033\s?|0)[1-9](?:[\s.-]?\d{2}){4}$/.test(v.trim()),
  nafCode: (v: string) => /^\d{2}\.?\d{2}[A-Z]$/i.test(v.trim()),
  website: (v: string) => /^(https?:\/\/|www\.)[^\s]+\.[a-z]{2,}/i.test(v.trim()),
};

/** Champ déduit du contenu (au moins 80 % des valeurs non vides correspondent). */
export function fieldFromValues(values: string[]): string | null {
  const vals = values.map((v) => v.trim()).filter(Boolean).slice(0, 200);
  if (vals.length < 2) return null;
  for (const [key, test] of Object.entries(looks)) {
    const n = vals.filter(test).length;
    if (n / vals.length >= 0.8) return key;
  }
  return null;
}

/** Ligne d'en-têtes la plus probable parmi les 15 premières (alias reconnus, cellules textuelles). */
export function detectHeaderRow(rows: string[][]): number {
  let best = 0;
  let bestScore = -Infinity;
  rows.slice(0, 15).forEach((r, i) => {
    const cells = r.filter((c) => c && c.trim());
    if (cells.length < 2) return;
    let score = 0;
    for (const c of cells) {
      if (fieldForHeader(c)) score += 3;
      if (isValidEmail(c) || /^\+?[\d\s.-]{6,}$/.test(c)) score -= 3;
      else if (/[a-zA-ZÀ-ÿ]/.test(c) && c.length <= 60) score += 0.5;
    }
    score += cells.length * 0.1;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

/**
 * Correspondance automatique : par en-tête, puis par contenu pour les colonnes restantes.
 * Un même champ n'est attribué qu'une fois (la première colonne gagne), sauf « notes ».
 * Clé : index de colonne (chaîne) ; valeur : champ, « custom:<clé> » ou "" (ignorée).
 */
export function autoMap(headers: string[], sample: string[][], custom: { key: string; label: string }[] = []): Record<string, string> {
  const mapping: Record<string, string> = {};
  const used = new Set<string>();
  headers.forEach((h, i) => {
    const f = fieldForHeader(h, custom);
    if (f && (!used.has(f) || f === 'notes')) {
      mapping[String(i)] = f;
      used.add(f);
    } else mapping[String(i)] = IGNORE;
  });
  headers.forEach((_h, i) => {
    if (mapping[String(i)]) return;
    const f = fieldFromValues(sample.map((r) => r[i] ?? ''));
    if (f && !used.has(f)) {
      mapping[String(i)] = f;
      used.add(f);
    }
  });
  return mapping;
}

/* ───────────── Normalisation des valeurs ───────────── */

export const digits = (v: string) => v.replace(/\D/g, '');

export function normalizePhone(v: string): string {
  const s = v.trim();
  if (!s) return '';
  let d = digits(s);
  if (s.startsWith('+33') || d.startsWith('0033')) d = '0' + d.replace(/^(0033|33)/, '');
  if (d.length === 9 && /^[1-9]/.test(d)) d = '0' + d;
  return d.length === 10 && d.startsWith('0') ? d.replace(/(\d{2})(?=\d)/g, '$1 ').trim() : s;
}

export function normalizePostalCode(v: string): string {
  const d = digits(v);
  if (d.length === 4) return '0' + d;
  return d.length === 5 ? d : v.trim();
}

export function departmentFromPostalCode(cp: string): string {
  if (!/^\d{5}$/.test(cp)) return '';
  if (cp.startsWith('97') || cp.startsWith('98')) return cp.slice(0, 3);
  if (cp.startsWith('20')) return Number(cp) < 20200 ? '2A' : '2B';
  return cp.slice(0, 2);
}

export function normalizeSiren(v: string): string {
  const d = digits(v);
  return d.length === 8 ? '0' + d : d.length === 9 ? d : '';
}
export function normalizeSiret(v: string): string {
  const d = digits(v);
  return d.length === 13 ? '0' + d : d.length === 14 ? d : '';
}

export function normalizeNaf(v: string): string {
  const m = /^(\d{2})\.?(\d{2})\s?([A-Z])$/i.exec(v.trim());
  return m ? `${m[1]}.${m[2]}${m[3]!.toUpperCase()}` : v.trim().toUpperCase();
}

export function normalizeWebsite(v: string): string {
  const s = v.trim();
  if (!s) return '';
  return /^https?:\/\//i.test(s) ? s : `https://${s.replace(/^\/\//, '')}`;
}

/** Date en AAAA-MM-JJ : JJ/MM/AAAA, AAAA-MM-JJ ou numéro de série Excel. */
export function normalizeDate(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
  if (m) {
    const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
    const d = new Date(Date.UTC(Number(y), Number(m[2]) - 1, Number(m[1])));
    return Number.isNaN(d.getTime()) || d.getUTCDate() !== Number(m[1]) ? null : d.toISOString().slice(0, 10);
  }
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (n > 20000 && n < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000).toISOString().slice(0, 10);
  }
  return null;
}

export function normalizeCivility(v: string): string {
  const h = normalizeHeader(v);
  if (!h) return '';
  if (['m', 'mr', 'monsieur', 'mister', 'homme', 'h'].includes(h)) return 'M.';
  if (['mme', 'madame', 'mrs', 'ms', 'femme', 'f', 'mlle', 'mademoiselle'].includes(h)) return 'Mme';
  return v.trim();
}

/** Valeur d'autorisation lue dans un fichier (oui, opt-in, accepté…). */
export function normalizeConsent(v: string): ConsentStatus | null {
  const h = normalizeHeader(v);
  if (!h) return null;
  if ((CONSENT_VALUES as readonly string[]).includes(v.trim())) return v.trim() as ConsentStatus;
  if (['oui', 'yes', 'y', 'o', '1', 'true', 'vrai', 'opt in', 'optin', 'accepte', 'consentement', 'inscrit', 'abonne', 'x'].includes(h)) return 'opt_in';
  if (['non', 'no', 'n', '0', 'false', 'faux', 'refus', 'refuse', 'opt out', 'optout', 'desinscrit', 'opposition'].includes(h)) return 'refused';
  if (h.includes('interet legitime')) return 'legitimate_interest';
  return null;
}

export interface ContactDraft {
  civility?: string;
  lastName?: string;
  firstName?: string;
  companyName?: string;
  commercialName?: string;
  jobTitle?: string;
  email?: string;
  emailNormalized?: string | null;
  phone?: string;
  siren?: string;
  siret?: string;
  nafCode?: string;
  activity?: string;
  address?: string;
  postalCode?: string;
  city?: string;
  department?: string;
  website?: string;
  source?: string;
  collectedAt?: string | null;
  consentStatus?: ConsentStatus;
  consentProof?: string;
  tags?: string[];
  notes?: string;
  customFields?: Record<string, string>;
}

export interface MappedRow {
  line: number;
  draft: ContactDraft;
  /** e-mail absent, e-mail invalide ou ligne vide. */
  emailState: 'valid' | 'missing' | 'invalid';
  empty: boolean;
}

/** Transforme une ligne en contact selon la correspondance (colonne → champ). */
export function mapRow(row: string[], mapping: Record<string, string>, line: number): MappedRow {
  const d: ContactDraft = {};
  const notes: string[] = [];
  const custom: Record<string, string> = {};
  let fullName = '';
  for (const [col, field] of Object.entries(mapping)) {
    if (!field) continue;
    const raw = (row[Number(col)] ?? '').toString().trim();
    if (!raw) continue;
    if (field.startsWith('custom:')) {
      custom[field.slice(7)] = raw;
      continue;
    }
    switch (field) {
      case 'email': {
        // Plusieurs adresses dans une cellule : la première valide est retenue.
        const first = raw.split(/[;,\s]+/).find((x) => isValidEmail(x)) ?? raw;
        d.email = first.trim();
        d.emailNormalized = normalizeEmail(first);
        break;
      }
      case 'phone':
        d.phone ??= normalizePhone(raw);
        break;
      case 'postalCode':
        d.postalCode = normalizePostalCode(raw);
        break;
      case 'siren':
        d.siren = normalizeSiren(raw) || undefined;
        break;
      case 'siret':
        d.siret = normalizeSiret(raw) || undefined;
        break;
      case 'nafCode':
        d.nafCode = normalizeNaf(raw);
        break;
      case 'website':
        d.website = normalizeWebsite(raw);
        break;
      case 'collectedAt':
        d.collectedAt = normalizeDate(raw);
        break;
      case 'civility':
        d.civility = normalizeCivility(raw);
        break;
      case 'consentStatus': {
        const c = normalizeConsent(raw);
        if (c) d.consentStatus = c;
        break;
      }
      case 'tags':
        d.tags = raw
          .split(/[,;|]/)
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 30);
        break;
      case 'notes':
        notes.push(raw);
        break;
      case 'fullName':
        fullName = raw;
        break;
      case 'department':
        d.department = /^\d{1,3}$|^2[AB]$/i.test(raw) ? raw.toUpperCase().padStart(2, '0') : raw;
        break;
      default:
        (d as Record<string, unknown>)[field] = raw;
    }
  }
  if (fullName && !d.lastName && !d.firstName) {
    const parts = fullName.replace(/^(m\.|mr|mme|monsieur|madame)\s+/i, '').split(/\s+/);
    if (parts.length >= 2) {
      // « DUPONT Jean » : nom en capitales en premier ; sinon « Jean Dupont ».
      if (parts[0] === parts[0]!.toUpperCase() && parts[0]!.length > 1 && parts[1] !== parts[1]!.toUpperCase()) {
        d.lastName = parts[0];
        d.firstName = parts.slice(1).join(' ');
      } else {
        d.firstName = parts[0];
        d.lastName = parts.slice(1).join(' ');
      }
    } else d.lastName = fullName;
  }
  if (!d.siren && d.siret) d.siren = d.siret.slice(0, 9);
  if (!d.department && d.postalCode) d.department = departmentFromPostalCode(d.postalCode) || undefined;
  if (notes.length) d.notes = notes.join('\n');
  if (Object.keys(custom).length) d.customFields = custom;
  const empty = !row.some((c) => c && c.trim());
  const emailState = !d.emailNormalized ? 'missing' : isValidEmail(d.emailNormalized) ? 'valid' : 'invalid';
  return { line, draft: d, emailState, empty };
}

/** Champs « fusionnables » d'un contact (hors e-mail, statut, consentement et compteurs). */
export const MERGEABLE_FIELDS = [
  'civility',
  'lastName',
  'firstName',
  'companyName',
  'commercialName',
  'jobTitle',
  'phone',
  'siren',
  'siret',
  'nafCode',
  'activity',
  'address',
  'postalCode',
  'city',
  'department',
  'website',
  'source',
  'collectedAt',
] as const;

/**
 * Doublon : « fill » complète seulement les champs vides ; « update » remplace par les valeurs
 * non vides du fichier. Dans les deux cas, le statut et l'opposition ne sont jamais levés.
 */
export function mergeDraft(existing: Record<string, unknown>, draft: ContactDraft, mode: 'fill' | 'update'): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of MERGEABLE_FIELDS) {
    const nv = draft[k];
    if (nv === undefined || nv === null || nv === '') continue;
    const cur = existing[k];
    if (mode === 'update' ? cur !== nv : cur === null || cur === undefined || cur === '') out[k] = nv;
  }
  if (draft.tags?.length) {
    const cur = (existing.tags as string[] | undefined) ?? [];
    const merged = [...new Set([...cur, ...draft.tags])];
    if (merged.length !== cur.length) out.tags = merged;
  }
  if (draft.notes) {
    const cur = (existing.notes as string | undefined) ?? '';
    if (!cur.includes(draft.notes)) out.notes = cur ? `${cur}\n${draft.notes}` : draft.notes;
  }
  if (draft.customFields) {
    const cur = (existing.customFields as Record<string, string> | undefined) ?? {};
    const next = { ...cur };
    let changed = false;
    for (const [k, v] of Object.entries(draft.customFields)) {
      if (mode === 'update' ? next[k] !== v : !next[k]) {
        next[k] = v;
        changed = true;
      }
    }
    if (changed) out.customFields = next;
  }
  return out;
}
