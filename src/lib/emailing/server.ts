import 'server-only';
/**
 * Socle serveur de l'emailing : réglages, droits (toujours vérifiés côté serveur), fournisseur
 * actif (clé déchiffrée uniquement ici, au moment de l'usage), URLs publiques, journal d'audit.
 */
import { cache } from 'react';
import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { mailAudit, mailProviders, settings } from '@/lib/db/schema';
import { AuthError, getCurrentUser, type SessionUser } from '@/lib/auth/session';
import { siteUrl } from '@/lib/seo/site-url';
import { canMail, MAIL_SETTINGS_KEY, parseMailSettings, type MailPermission, type MailSettings } from './config';
import { decryptSecret, unsubscribeToken } from './crypto';
import { createResendProvider } from './providers/resend';
import { createSimulationProvider } from './providers/simulation';
import type { EngineDeps, ProviderHandle } from './engine/tick';

export const getMailSettings = cache(async (): Promise<MailSettings> => {
  const [row] = await db.select().from(settings).where(eq(settings.key, MAIL_SETTINGS_KEY));
  return parseMailSettings(row?.value);
});

export async function saveMailSettings(value: MailSettings) {
  const v = value as unknown as Record<string, unknown>;
  await db.insert(settings).values({ key: MAIL_SETTINGS_KEY, value: v }).onConflictDoUpdate({ target: settings.key, set: { value: v, updatedAt: new Date() } });
}

export async function hasMail(user: SessionUser, permission: MailPermission) {
  return canMail(user.role, permission, (await getMailSettings()).rolePermissions);
}

export async function requireMail(permission: MailPermission): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/admin/login');
  if (!(await hasMail(user, permission))) redirect('/admin?refus=1');
  return user;
}

export async function assertMail(permission: MailPermission): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new AuthError('Session expirée : reconnectez-vous.');
  if (!(await hasMail(user, permission))) throw new AuthError('Action non autorisée pour votre rôle.');
  return user;
}

/** Journal des actions sensibles : jamais de clé, de secret ni de contenu d'e-mail. */
export async function mailAuditLog(action: string, userId: string | null, target?: string | null, data?: Record<string, unknown>) {
  try {
    await db.insert(mailAudit).values({ action, userId, target: target ?? null, data });
  } catch (err) {
    console.error('[emailing] journal', (err as Error).message);
  }
}

/* ───────────── Fournisseurs ───────────── */

export const secretAad = (provider: string, field: 'api_key' | 'webhook_secret') => `emailing:${provider}:${field}`;

export async function getProviderRow(key: string) {
  const [row] = await db.select().from(mailProviders).where(eq(mailProviders.key, key));
  return row ?? null;
}

/** Fournisseur prêt à l'emploi (null si non configuré). La clé ne quitte jamais le serveur. */
export async function loadProvider(key: string): Promise<ProviderHandle | null> {
  if (key === 'simulation') {
    const row = await getProviderRow('simulation');
    return { provider: createSimulationProvider(), active: row?.active ?? false, planDailyCap: row?.planDailyCap ?? 100, planMonthlyCap: row?.planMonthlyCap ?? 3000 };
  }
  if (key !== 'resend') return null;
  const row = await getProviderRow('resend');
  if (!row?.apiKeyEncrypted) return null;
  const apiKey = decryptSecret(row.apiKeyEncrypted, secretAad('resend', 'api_key'));
  if (!apiKey) return null;
  const webhookSecret = decryptSecret(row.webhookSecretEncrypted, secretAad('resend', 'webhook_secret'));
  return { provider: createResendProvider(apiKey, { webhookSecret }), active: row.active, planDailyCap: row.planDailyCap, planMonthlyCap: row.planMonthlyCap };
}

/* ───────────── URLs publiques ───────────── */

function baseOrigin(s: MailSettings) {
  return (s.general.siteUrl || siteUrl('/')).replace(/\/$/, '');
}
export function unsubscribePageUrl(s: MailSettings, messageId: string) {
  const base = (s.general.unsubscribeUrl || `${baseOrigin(s)}/desinscription`).replace(/\/$/, '');
  return `${base}/${unsubscribeToken(messageId)}`;
}
export function oneClickUrl(s: MailSettings, messageId: string) {
  return `${baseOrigin(s)}/api/emailing/desinscription/${unsubscribeToken(messageId)}`;
}
export const quoteUrl = (s: MailSettings) => s.general.quoteUrl || `${baseOrigin(s)}/`;

export async function engineDeps(budgetMs: number, mode = 'web'): Promise<EngineDeps> {
  const s = await getMailSettings();
  return {
    db,
    settings: s,
    workerId: `${mode}:${randomUUID().slice(0, 8)}`,
    deadline: Date.now() + budgetMs,
    now: () => new Date(),
    getProvider: loadProvider,
    unsubscribeUrl: (id) => unsubscribePageUrl(s, id),
    oneClickUrl: (id) => oneClickUrl(s, id),
    quoteUrl: quoteUrl(s),
    log: (level, message, data) => console[level === 'info' ? 'log' : level](`[emailing] ${message}`, data ?? ''),
  };
}
