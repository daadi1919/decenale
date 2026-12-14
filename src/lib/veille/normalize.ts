/**
 * Normalisation et clés de dédoublonnage. Fonctions pures, testées dans tests/veille.test.ts.
 */
import { isValidSiren, isValidSiret, onlyDigits } from '@/lib/forms/siren';

export { isValidSiren, isValidSiret, onlyDigits };

const stripAccents = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Supprime accents, ponctuation et espaces multiples ; majuscules. */
export function normalizeText(v: string | null | undefined): string {
  return stripAccents(v ?? '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .toUpperCase();
}

export function personKey(lastName?: string | null, firstNames?: string | null, legalSiren?: string | null): string {
  if (legalSiren && /^\d{9}$/.test(legalSiren)) return `PM:${legalSiren}`;
  const first = normalizeText(firstNames).split(' ')[0] ?? '';
  return `PP:${normalizeText(lastName)}|${first}`;
}

export function roleKey(code?: string | null, role?: string | null): string {
  return code ? `C:${code}` : `L:${normalizeText(role)}`;
}

/**
 * Numéro de téléphone français : forme canonique +33XXXXXXXXX pour la déduplication.
 * Retourne null si la valeur n'a pas la forme d'un numéro (aucune correction « devinée »).
 */
export function normalizePhone(v: string): string | null {
  const raw = v.replace(/[\s.\-()/]/g, '');
  let digits: string;
  if (/^\+33\d{9}$/.test(raw)) digits = raw.slice(3);
  else if (/^0033\d{9}$/.test(raw)) digits = raw.slice(4);
  else if (/^0\d{9}$/.test(raw)) digits = raw.slice(1);
  else if (/^\+(?:262|269|590|594|596|687|689)\d{6,9}$/.test(raw)) return raw;
  else return null;
  if (!/^[1-9]/.test(digits)) return null;
  return `+33${digits}`;
}

export function formatPhoneFr(e164: string): string {
  if (!e164.startsWith('+33') || e164.length !== 12) return e164;
  return `0${e164.slice(3)}`.replace(/(\d{2})(?=\d)/g, '$1 ');
}

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
export function normalizeEmail(v: string): string | null {
  const e = v.trim().toLowerCase().replace(/^mailto:/, '').split('?')[0]!;
  return EMAIL_RE.test(e) ? e : null;
}

/** URL de site : https par défaut, sans fragment ni barre finale, hôte en minuscules. */
export function normalizeUrl(v: string): string | null {
  let s = v.trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null;
    const path = u.pathname.replace(/\/+$/, '');
    return `${u.protocol}//${u.hostname.toLowerCase()}${u.port ? `:${u.port}` : ''}${path}${u.search}`;
  } catch {
    return null;
  }
}

export function hostnameOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

export function normalizeContact(kind: string, value: string): string | null {
  if (kind === 'phone') return normalizePhone(value);
  if (kind === 'email') return normalizeEmail(value);
  return normalizeUrl(value);
}

/** Messageries grand public : une adresse de ce type n'est pas rattachable au domaine d'une entreprise. */
export const FREEMAIL_DOMAINS = new Set([
  'gmail.com', 'yahoo.fr', 'yahoo.com', 'hotmail.fr', 'hotmail.com', 'outlook.fr', 'outlook.com', 'live.fr', 'live.com',
  'orange.fr', 'wanadoo.fr', 'free.fr', 'sfr.fr', 'neuf.fr', 'laposte.net', 'icloud.com', 'me.com', 'aol.com', 'bbox.fr',
  'gmx.fr', 'protonmail.com', 'proton.me',
]);

/** Date ISO (AAAA-MM-JJ) ou null. Refuse les dates incohérentes (ex. 3009-03-23 relevée dans le BODACC). */
export function isoDate(v: unknown, now = new Date()): string | null {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v.trim());
  if (!m) return null;
  const y = Number(m[1]);
  if (y < 1800 || y > now.getFullYear() + 1) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.getUTCDate() !== Number(m[3])) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

const MONTHS: Record<string, string> = {
  janvier: '01', fevrier: '02', mars: '03', avril: '04', mai: '05', juin: '06',
  juillet: '07', aout: '08', septembre: '09', octobre: '10', novembre: '11', decembre: '12',
};

/** « 10 décembre 2009 » → 2009-12-10 (format texte des jugements BODACC). */
export function frenchTextDate(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = /(\d{1,2})(?:er)?\s+([a-z]+)\s+(\d{4})/i.exec(stripAccents(v));
  if (!m) return isoDate(v);
  const month = MONTHS[m[2]!.toLowerCase()];
  if (!month) return null;
  return isoDate(`${m[3]}-${month}-${m[1]!.padStart(2, '0')}`);
}

export function monthsBetween(fromIso: string, to = new Date()): number {
  const f = new Date(`${fromIso}T00:00:00Z`);
  return (
    (to.getUTCFullYear() - f.getUTCFullYear()) * 12 + (to.getUTCMonth() - f.getUTCMonth()) - (to.getUTCDate() < f.getUTCDate() ? 1 : 0)
  );
}

export function departmentFromPostalCode(cp?: string | null): string | null {
  if (!cp || !/^\d{5}$/.test(cp)) return null;
  if (cp.startsWith('97') || cp.startsWith('98')) return cp.slice(0, 3);
  if (cp.startsWith('20')) return Number(cp) < 20200 ? '2A' : '2B';
  return cp.slice(0, 2);
}

export function departmentFromCityCode(code?: string | null): string | null {
  if (!code || !/^[0-9][0-9AB][0-9]{3}$/i.test(code)) return null;
  return code.startsWith('97') || code.startsWith('98') ? code.slice(0, 3) : code.slice(0, 2).toUpperCase();
}

/** Découpe une saisie libre (virgules, espaces, retours à la ligne) en liste dédoublonnée. */
export function splitList(v: unknown): string[] {
  if (Array.isArray(v)) return [...new Set(v.map(String).map((s) => s.trim()).filter(Boolean))];
  if (typeof v !== 'string') return [];
  return [...new Set(v.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
}
