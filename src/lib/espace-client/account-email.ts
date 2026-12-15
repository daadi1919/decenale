import 'server-only';
/**
 * E-mails de compte de l'espace client (bienvenue, réinitialisation par le cabinet, nouveau
 * contrat) : modèle administrable (table notification_templates) ou texte par défaut,
 * identité visuelle et coordonnées issues des paramètres du site. Le mot de passe temporaire
 * n'existe qu'en mémoire le temps de l'envoi : il n'est ni journalisé ni enregistré.
 */
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { notificationTemplates } from '@/lib/db/schema';
import { sendEmail } from '@/lib/notifications';
import { getSettings } from '@/lib/content/queries';
import { ACCOUNT_EMAILS, type AccountEmailEvent } from './activation';
import { renderTemplate } from './config';
import { siteBaseUrl } from './server';

export type EmailOutcome = { status: 'sent' } | { status: 'failed'; error: string } | { status: 'not_configured'; error: string };

export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.NOTIFY_FROM_EMAIL);

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface AccountEmailVars {
  prenom: string;
  nom: string;
  email: string;
  mot_de_passe?: string;
  validite?: string;
  contrat?: string;
  assureur?: string;
}

export async function renderAccountEmail(event: AccountEmailEvent, vars: AccountEmailVars) {
  const def = ACCOUNT_EMAILS.find((e) => e.event === event)!;
  const [tpl] = await db.select().from(notificationTemplates).where(eq(notificationTemplates.event, event));
  const { site, contact, legal } = await getSettings();
  const brand = site.name || legal.companyName || 'Espace client';
  const base = siteBaseUrl();
  const url = `${base}/espace-client`;
  const all: Record<string, string> = { ...(vars as unknown as Record<string, string>), url, nom_commercial: brand };
  const source = tpl?.body?.trim() || def.body;
  const subject = renderTemplate(tpl?.subject?.trim() || def.subject, all).trim();
  const text = renderTemplate(source, all);

  // Version HTML : mêmes textes (modèle et variables échappés), bouton d'accès, pied aux coordonnées du cabinet.
  const escaped = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, esc(v ?? '')]));
  const htmlBody = renderTemplate(esc(source), escaped)
    .split('\n')
    .map((l) => (l.trim() ? `<p style="margin:0 0 12px">${l}</p>` : ''))
    .join('');
  const logo = site.logo ? (/^https?:\/\//.test(site.logo) ? site.logo : `${base}${site.logo.startsWith('/') ? '' : '/'}${site.logo}`) : '';
  const footer = [legal.companyName || brand, contact.address, contact.phone, contact.email].filter(Boolean).map(esc).join(' · ');
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#f4f7fb;font-family:Arial,Helvetica,sans-serif;color:#1f2a37">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7fb;padding:24px 0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#14335c;padding:20px 28px;color:#ffffff;font-size:20px;font-weight:bold">${logo ? `<img src="${esc(logo)}" alt="${esc(brand)}" height="36" style="display:block;max-height:36px">` : esc(brand)}</td></tr>
<tr><td style="padding:28px;font-size:15px;line-height:1.55">${htmlBody}
<p style="margin:24px 0"><a href="${esc(url)}" style="display:inline-block;background:#2274dd;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:8px">Accéder à mon espace client</a></p></td></tr>
<tr><td style="padding:16px 28px;background:#f4f7fb;font-size:12px;color:#5b6b7f">${footer}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}

/** Envoi via le service déjà configuré sur le site ; aucune donnée sensible n'est renvoyée. */
export async function sendAccountEmailTemplate(to: string, event: AccountEmailEvent, vars: AccountEmailVars): Promise<EmailOutcome> {
  if (!emailConfigured()) return { status: 'not_configured', error: 'Envoi d’e-mails non configuré (RESEND_API_KEY, NOTIFY_FROM_EMAIL).' };
  try {
    const { subject, text, html } = await renderAccountEmail(event, vars);
    const ok = await sendEmail([to], subject, text, html);
    return ok ? { status: 'sent' } : { status: 'failed', error: 'Envoi refusé par le service d’e-mails.' };
  } catch (err) {
    return { status: 'failed', error: err instanceof Error && err.name === 'TimeoutError' ? 'Délai d’envoi dépassé.' : 'Erreur lors de l’envoi.' };
  }
}
