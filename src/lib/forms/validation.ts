import { z } from 'zod';
import type { FormField, FormStep } from './types';
import { isValidSirenOrSiret, onlyDigits } from './siren';

export interface ValidationContext {
  /** Noms des métiers publiés. */
  trades: string[];
  /** Noms des offres publiées. */
  products: string[];
}

const blankToUndefined = (v: unknown) => {
  if (v === null || v === undefined) return undefined;
  if (typeof v === 'string' && v.trim() === '') return undefined;
  if (Array.isArray(v) && v.length === 0) return undefined;
  return v;
};

const REQUIRED = 'Ce champ est nécessaire.';
const INVALID = 'Vérifiez ce champ.';

function isRealDate(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function oneOf(options: string[]) {
  return z.string().refine((v) => options.includes(v), { error: 'Choisissez une option proposée.' });
}

function baseSchema(field: FormField, ctx: ValidationContext): z.ZodType {
  const opts = (field.options ?? []).filter(Boolean);
  switch (field.type) {
    case 'email':
      return z.string().trim().toLowerCase().max(254).pipe(z.email({ error: 'Adresse e-mail invalide.' }));
    case 'tel':
      return z
        .string()
        .trim()
        .max(30)
        .refine((v) => /^[0-9+().\s-]+$/.test(v) && onlyDigits(v).length >= 10 && onlyDigits(v).length <= 15, {
          error: 'Numéro de téléphone invalide.',
        });
    case 'siren':
      return z
        .string()
        .trim()
        .transform(onlyDigits)
        .refine(isValidSirenOrSiret, { error: 'Numéro SIREN (9 chiffres) ou SIRET (14 chiffres) invalide.' });
    case 'postal_code':
      return z.string().trim().regex(/^\d{5}$/, { error: 'Code postal à 5 chiffres.' });
    case 'date':
      return z.string().trim().refine(isRealDate, { error: 'Date invalide.' });
    case 'number':
    case 'money': {
      let n = z.coerce.number({ error: INVALID }).finite();
      n = n.min(field.min ?? 0, { error: `Valeur minimale : ${field.min ?? 0}.` });
      n = n.max(field.max ?? 1_000_000_000, { error: 'Valeur trop élevée.' });
      return field.type === 'number' ? n.int({ error: 'Nombre entier attendu.' }) : n;
    }
    case 'select':
    case 'radio':
      return opts.length ? oneOf(opts) : z.string().trim().max(200);
    case 'multiselect':
      return z.array(opts.length ? oneOf(opts) : z.string().max(200)).max(50);
    case 'trade':
      return ctx.trades.length ? oneOf([...ctx.trades, ...opts]) : z.string().trim().max(200);
    case 'trades':
      return z.array(ctx.trades.length ? oneOf([...ctx.trades, ...opts]) : z.string().max(200)).max(30);
    case 'product':
      return ctx.products.length ? oneOf([...ctx.products, ...opts]) : z.string().trim().max(200);
    case 'consent':
      return z.literal(true, { error: 'Cochez la case pour continuer.' });
    case 'textarea':
      return z.string().trim().max(3000, { error: '3 000 caractères maximum.' });
    case 'text':
    default:
      return z.string().trim().max(300, { error: '300 caractères maximum.' });
  }
}

export function isFieldRequired(field: FormField) {
  if (field.type === 'consent') return true;
  if (field.type === 'siren' && field.allowNone) return false;
  return Boolean(field.required);
}

export function fieldSchema(field: FormField, ctx: ValidationContext): z.ZodType {
  const base = baseSchema(field, ctx);
  if (isFieldRequired(field)) {
    return z.preprocess(blankToUndefined, base.optional()).refine((v) => v !== undefined, { error: REQUIRED });
  }
  return z.preprocess(blankToUndefined, base.optional());
}

export function stepSchema(step: FormStep, ctx: ValidationContext) {
  return z.object(Object.fromEntries(step.fields.map((f) => [f.key, fieldSchema(f, ctx)])));
}

export function stepsSchema(steps: FormStep[], ctx: ValidationContext) {
  return z.object(Object.fromEntries(steps.flatMap((s) => s.fields).map((f) => [f.key, fieldSchema(f, ctx)])));
}

/** Retourne un dictionnaire clé de champ → premier message d'erreur. */
export function flattenErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '_');
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** Contrôle de cohérence d'une définition de formulaire saisie dans le back-office. */
export function checkFormDefinition(steps: FormStep[]): string[] {
  const problems: string[] = [];
  const keys = new Set<string>();
  if (!steps.length) problems.push('Le formulaire doit contenir au moins une étape.');
  let consentCount = 0;
  for (const s of steps) {
    if (!s.fields.length) problems.push(`L’étape « ${s.title || s.id} » ne contient aucun champ.`);
    for (const f of s.fields) {
      if (!/^[a-zA-Z][a-zA-Z0-9_]{0,40}$/.test(f.key)) problems.push(`Clé de champ invalide : « ${f.key} » (lettres, chiffres, _).`);
      if (keys.has(f.key)) problems.push(`Clé de champ en double : « ${f.key} ».`);
      keys.add(f.key);
      if (f.type === 'consent') consentCount++;
      if (['select', 'radio', 'multiselect'].includes(f.type) && !(f.options ?? []).filter(Boolean).length)
        problems.push(`Le champ « ${f.label} » doit proposer au moins une option.`);
    }
  }
  if (consentCount !== 1) problems.push('Le formulaire doit contenir exactement une case de consentement.');
  const all = steps.flatMap((s) => s.fields);
  if (!all.some((f) => f.mapTo === 'phone' || f.mapTo === 'email'))
    problems.push('Au moins un champ doit être rattaché au téléphone ou à l’e-mail du contact.');
  return problems;
}
