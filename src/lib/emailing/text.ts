/**
 * Texte des e-mails : normalisation et validation des adresses, variables {{nom}} et
 * {{nom|valeur de remplacement}}, nettoyage du HTML saisi, version texte, pied de page légal.
 * Fichier pur, testable directement.
 */

export const normalizeHeader = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’'`´_./\\()\[\]:#°-]+/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/* ───────────── Adresses e-mail ───────────── */

export function normalizeEmail(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = String(v)
    .trim()
    .replace(/^mailto:/i, '')
    .replace(/^<|>$/g, '')
    .trim()
    .toLowerCase();
  return s || null;
}

const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,63}$/;

/** Validation syntaxique stricte (pas de vérification de boîte : aucune connexion SMTP). */
export function isValidEmail(v: string | null | undefined): boolean {
  const e = normalizeEmail(v);
  if (!e || e.length > 254) return false;
  const [local, domain] = e.split('@');
  if (!local || !domain || local.length > 64) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  return EMAIL_RE.test(e);
}

/** Liste d'adresses séparées par des virgules, points-virgules ou espaces (adresses valides uniquement). */
export function parseEmailList(v: string): string[] {
  return [...new Set(v.split(/[,;\s]+/).map((x) => normalizeEmail(x)).filter((x): x is string => !!x && isValidEmail(x)))];
}

/* ───────────── Variables ───────────── */

const VAR_RE = /\{\{\s*([a-z0-9_]+)\s*(?:\|([^}]*))?\}\}/gi;

/** Variables citées (sans doublon) dans un ou plusieurs textes. */
export function variablesIn(...texts: string[]): string[] {
  const out = new Set<string>();
  for (const t of texts) for (const m of t.matchAll(VAR_RE)) out.add(m[1]!.toLowerCase());
  return [...out];
}

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export interface RenderResult {
  output: string;
  /** Variables sans valeur ni valeur de remplacement : l'e-mail ne doit pas partir. */
  missing: string[];
}

/**
 * Remplace les variables. Ordre : valeur du contact, valeur de remplacement écrite dans le
 * modèle ({{prenom|Madame, Monsieur}}), valeur de remplacement de la configuration.
 * `rawHtml` : variables dont la valeur est du HTML de confiance (signature, liens générés).
 */
export function renderTemplate(
  template: string,
  values: Record<string, string | null | undefined>,
  opts: { html?: boolean; fallbacks?: Record<string, string>; rawHtml?: string[] } = {},
): RenderResult {
  const missing = new Set<string>();
  const output = template.replace(VAR_RE, (_all, name: string, inlineFallback: string | undefined) => {
    const key = name.toLowerCase();
    const known = Object.prototype.hasOwnProperty.call(values, key);
    let value = known ? (values[key] ?? '').toString().trim() : '';
    if (!value && inlineFallback !== undefined) value = inlineFallback.trim();
    if (!value && opts.fallbacks?.[key]) value = opts.fallbacks[key]!.trim();
    if (!value) {
      // Une variable vide avec une valeur de remplacement vide explicite ({{x|}}) est acceptée.
      if (inlineFallback !== undefined) return '';
      missing.add(key);
      return '';
    }
    if (!opts.html || opts.rawHtml?.includes(key)) return value;
    return escapeHtml(value);
  });
  return { output, missing: [...missing] };
}

/* ───────────── HTML ───────────── */

/**
 * Nettoyage du HTML saisi dans l'éditeur : retire scripts, cadres, formulaires, gestionnaires
 * d'événements et URL dangereuses. Les e-mails n'exécutent pas de script, mais la prévisualisation
 * du back-office ne doit rien exécuter non plus (elle est en plus isolée dans un cadre sandbox).
 */
export function sanitizeEmailHtml(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\s*(script|style|iframe|object|embed|form|input|button|textarea|select|meta|link|base|svg|math|frame|frameset|applet)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*\/?\s*(script|iframe|object|embed|form|input|button|textarea|select|meta|link|base|svg|math|frame|frameset|applet)\b[^>]*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+(href|src|action|formaction|background|poster)\s*=\s*("|')?\s*(javascript|vbscript|data(?!:image\/(png|jpe?g|gif|webp);base64,))[^"'>\s]*("|')?/gi, ' $1="#"')
    .replace(/expression\s*\(/gi, '(')
    .trim();
}

export function htmlToText(html: string): string {
  return html
    .replace(/<\s*(style|script)\b[\s\S]*?<\/\s*\1\s*>/gi, '')
    .replace(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => {
      const l = label.replace(/<[^>]+>/g, '').trim();
      return l && l !== href && !href.startsWith('{{') ? `${l} (${href})` : href;
    })
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*li\b[^>]*>/gi, '\n• ')
    .replace(/<\s*\/\s*(p|div|h[1-6]|li|tr|table|ul|ol|blockquote)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Bouton compatible avec les clients de messagerie (tableau + lien). */
export function buttonHtml(label: string, href: string, color = '#2274dd'): string {
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:16px 0"><tr><td style="border-radius:8px;background:${color}"><a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 22px;font-family:Arial,sans-serif;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px">${escapeHtml(label)}</a></td></tr></table>`;
}

/** Document HTML complet envoyé (styles en ligne, largeur adaptée au mobile). */
export function wrapEmailHtml(body: string, opts: { footerHtml?: string } = {}): string {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head><body style="margin:0;padding:0;background:#f5f8fc"><div style="max-width:640px;margin:0 auto;padding:24px 16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1f3049"><div style="background:#ffffff;border-radius:12px;padding:24px">${body}</div>${opts.footerHtml ? `<div style="padding:16px 8px;font-size:12px;line-height:1.5;color:#546680">${opts.footerHtml}</div>` : ''}</div></body></html>`;
}

/** Pied de page légal : identité de l'expéditeur, motif du contact et lien de désinscription. */
export function legalFooter(opts: { companyName: string; legalAddress: string; unsubscribeUrl: string; includeLink: boolean }): { html: string; text: string } {
  const who = [opts.companyName, opts.legalAddress].filter(Boolean).join(' — ');
  const reason = 'Vous recevez ce message car votre adresse figure dans notre fichier de contacts professionnels.';
  const link = opts.includeLink ? `Pour ne plus recevoir nos e-mails : <a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:#546680">se désinscrire</a>.` : '';
  const html = [escapeHtml(who), escapeHtml(reason), link].filter(Boolean).join('<br>');
  const text = [who, reason, opts.includeLink ? `Pour ne plus recevoir nos e-mails : ${opts.unsubscribeUrl}` : ''].filter(Boolean).join('\n');
  return { html, text };
}

/** Le modèle contient-il le lien de désinscription ? Sinon, il est ajouté au pied de page. */
export const hasUnsubscribeVariable = (s: string) => /\{\{\s*lien_desinscription\s*(\|[^}]*)?\}\}/i.test(s);
