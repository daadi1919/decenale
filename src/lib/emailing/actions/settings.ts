'use server';

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { mailCustomFields, mailProviders } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { canManageSecrets, CONTACT_FIELDS, MAIL_PERMISSION_VALUES, mailSettingsSchema, SYSTEM_VARIABLES, WEEKDAYS, type MailPermission } from '../config';
import { encryptSecret, MissingMasterKeyError, masterKeyConfigured, secretHint } from '../crypto';
import { PROVIDER_KEYS } from '../providers/registry';
import { isValidEmail, normalizeHeader, parseEmailList } from '../text';
import { getMailSettings, getProviderRow, loadProvider, mailAuditLog, saveMailSettings, secretAad } from '../server';
import { bool, guard, int, refresh, str, uuid } from './common';

const PATH = '/admin/emailing/configuration';

/** Réglages d'envoi et paramètres généraux (droit « configuration »). */
export async function saveMailSettingsAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:settings');
  if ('error' in g) return g.error;
  const cur = await getMailSettings();
  const section = str(fd, 'section');
  const next = structuredClone(cur);
  const errors: string[] = [];
  if (section === 'sending') {
    const n = (k: string, min: number, max: number) => {
      const v = int(fd, k);
      if (v === null || Number.isNaN(v) || v < min || v > max) {
        errors.push(`Valeur invalide : ${k}.`);
        return 0;
      }
      return v;
    };
    next.sending = {
      ...cur.sending,
      dailyLimit: n('dailyLimit', 0, 100000),
      monthlyLimit: n('monthlyLimit', 0, 10000000),
      days: fd.getAll('days').map(Number).filter((d) => WEEKDAYS.some((w) => w.value === d)),
      start: str(fd, 'start'),
      end: str(fd, 'end'),
      timezone: str(fd, 'timezone') || 'Europe/Paris',
      maxAttempts: n('maxAttempts', 1, 10),
      retryMinutes: n('retryMinutes', 1, 720),
      minDaysBetween: n('minDaysBetween', 0, 365),
      reservedForOtherSends: n('reservedForOtherSends', 0, 100000),
      spread: bool(fd, 'spread'),
      trackOpens: bool(fd, 'trackOpens'),
      trackClicks: bool(fd, 'trackClicks'),
    };
    if (!next.sending.days.length) errors.push('Choisissez au moins un jour d’envoi.');
    if (next.sending.start >= next.sending.end) errors.push('L’heure de fin doit suivre l’heure de début.');
    if (next.sending.monthlyLimit && next.sending.dailyLimit > next.sending.monthlyLimit) errors.push('La limite quotidienne dépasse la limite mensuelle.');
    // Ne jamais dépasser le plafond du fournisseur actif.
    const prov = await getProviderRow(cur.activeProvider);
    if (prov && prov.planDailyCap > 0 && next.sending.dailyLimit + next.sending.reservedForOtherSends > prov.planDailyCap)
      errors.push(`Limite quotidienne + envois réservés (${next.sending.dailyLimit + next.sending.reservedForOtherSends}) supérieurs au plafond du fournisseur (${prov.planDailyCap}/jour).`);
    if (prov && prov.planMonthlyCap > 0 && (next.sending.monthlyLimit === 0 || next.sending.monthlyLimit > prov.planMonthlyCap)) errors.push(`La limite mensuelle doit rester inférieure ou égale au plafond du fournisseur (${prov.planMonthlyCap}/mois).`);
  } else if (section === 'general') {
    const fallbacks: Record<string, string> = {};
    for (const [k, v] of fd.entries()) {
      const m = /^fb_(.+)$/.exec(k);
      if (m && typeof v === 'string' && v.trim()) fallbacks[m[1]!] = v.trim().slice(0, 300);
    }
    next.general = {
      signature: String(fd.get('signature') ?? '').slice(0, 5000),
      companyName: str(fd, 'companyName'),
      companyContact: str(fd, 'companyContact'),
      legalAddress: str(fd, 'legalAddress'),
      siteUrl: str(fd, 'siteUrl'),
      unsubscribeUrl: str(fd, 'unsubscribeUrl'),
      quoteUrl: str(fd, 'quoteUrl'),
      testRecipients: parseEmailList(str(fd, 'testRecipients')).join(', '),
      fallbacks,
    };
    for (const k of ['siteUrl', 'unsubscribeUrl', 'quoteUrl'] as const) if (next.general[k] && !/^https:\/\/[^\s]+$/.test(next.general[k])) errors.push(`${k} doit être une URL https.`);
    const bad = str(fd, 'testRecipients').split(/[\s,;]+/).filter((e) => e && !isValidEmail(e));
    if (bad.length) errors.push(`Adresses de test invalides : ${bad.join(', ')}`);
  } else if (section === 'module') {
    next.enabled = bool(fd, 'enabled');
    const p = str(fd, 'activeProvider');
    if (!PROVIDER_KEYS.includes(p)) errors.push('Fournisseur inconnu.');
    next.activeProvider = p;
  } else if (section === 'roles') {
    if (g.user.role !== 'admin') return { ok: false, message: 'Seul un administrateur peut modifier les droits.' };
    const pick = (role: string) => fd.getAll(`perm_${role}`).map(String).filter((p): p is MailPermission => (MAIL_PERMISSION_VALUES as string[]).includes(p));
    next.rolePermissions = { editor: pick('editor'), sales: pick('sales') };
  } else return { ok: false, message: 'Section inconnue.' };
  if (errors.length) return { ok: false, errors };
  const parsed = mailSettingsSchema.safeParse(next);
  if (!parsed.success) return { ok: false, message: 'Réglages invalides.' };
  await saveMailSettings(parsed.data);
  await mailAuditLog(`settings.${section}`, g.user.id, null, section === 'module' ? { enabled: next.enabled, provider: next.activeProvider } : undefined);
  refresh(PATH);
  return { ok: true, message: section === 'module' && next.enabled ? 'Module activé. Aucune campagne n’est lancée sans votre confirmation.' : 'Réglages enregistrés.' };
}

/**
 * Fournisseur : réglages non secrets (droit « configuration ») ; clé et secret de webhook
 * réservés aux administrateurs, chiffrés (AES-256-GCM) avant écriture, jamais renvoyés.
 */
export async function saveProviderAction(key: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:settings');
  if ('error' in g) return g.error;
  if (!PROVIDER_KEYS.includes(key)) return { ok: false, message: 'Fournisseur inconnu.' };
  const errors: string[] = [];
  const fromEmail = str(fd, 'fromEmail');
  const replyTo = str(fd, 'replyTo');
  if (fromEmail && !isValidEmail(fromEmail)) errors.push('Adresse d’expédition invalide.');
  if (replyTo && !isValidEmail(replyTo)) errors.push('Adresse de réponse invalide.');
  const domain = str(fd, 'domain').toLowerCase();
  if (domain && fromEmail && !fromEmail.toLowerCase().endsWith(`@${domain}`)) errors.push('L’adresse d’expédition doit appartenir au domaine d’envoi vérifié.');
  const daily = int(fd, 'planDailyCap');
  const monthly = int(fd, 'planMonthlyCap');
  if (daily === null || Number.isNaN(daily) || daily < 0 || monthly === null || Number.isNaN(monthly) || monthly < 0) errors.push('Plafonds du forfait invalides (0 = sans plafond quotidien).');
  const values: Partial<typeof mailProviders.$inferInsert> = { domain, fromName: str(fd, 'fromName'), fromEmail, replyTo, planDailyCap: daily as number, planMonthlyCap: monthly as number, updatedAt: new Date() };
  const apiKey = str(fd, 'apiKey');
  const webhookSecret = str(fd, 'webhookSecret');
  if (apiKey || webhookSecret) {
    if (!canManageSecrets(g.user.role)) return { ok: false, message: 'Seul un administrateur peut définir une clé ou un secret.' };
    if (!masterKeyConfigured()) return { ok: false, message: 'EMAILING_ENCRYPTION_KEY n’est pas configurée côté serveur : impossible de chiffrer la clé.' };
    if (key === 'resend' && apiKey && !/^re_[A-Za-z0-9_-]{8,}$/.test(apiKey)) errors.push('Format de clé Resend inattendu (re_…).');
    if (webhookSecret && !/^whsec_[A-Za-z0-9+/=]{16,}$/.test(webhookSecret)) errors.push('Format de secret de webhook inattendu (whsec_…).');
  }
  if (errors.length) return { ok: false, errors };
  try {
    if (apiKey) {
      values.apiKeyEncrypted = encryptSecret(apiKey, secretAad(key, 'api_key'));
      values.apiKeyHint = secretHint(apiKey);
      values.lastTestAt = null;
      values.lastTestOk = null;
      values.lastTestMessage = null;
    }
    if (webhookSecret) values.webhookSecretEncrypted = encryptSecret(webhookSecret, secretAad(key, 'webhook_secret'));
  } catch (err) {
    return { ok: false, message: err instanceof MissingMasterKeyError ? err.message : 'Chiffrement impossible.' };
  }
  await db.insert(mailProviders).values({ key, ...values }).onConflictDoUpdate({ target: mailProviders.key, set: values });
  await mailAuditLog('provider.save', g.user.id, key, { apiKeyChanged: Boolean(apiKey), webhookSecretChanged: Boolean(webhookSecret) });
  refresh(PATH);
  return { ok: true, message: apiKey || webhookSecret ? 'Fournisseur enregistré. La clé est chiffrée et ne sera plus jamais affichée.' : 'Fournisseur enregistré.' };
}

export async function deleteProviderSecretAction(key: string, field: 'api_key' | 'webhook_secret'): Promise<ActionResult> {
  const g = await guard('mail:settings');
  if ('error' in g) return g.error;
  if (!canManageSecrets(g.user.role)) return { ok: false, message: 'Réservé aux administrateurs.' };
  if (!PROVIDER_KEYS.includes(key)) return { ok: false, message: 'Fournisseur inconnu.' };
  const values = field === 'api_key' ? { apiKeyEncrypted: null, apiKeyHint: null, active: false, lastTestOk: null } : { webhookSecretEncrypted: null };
  await db.update(mailProviders).set({ ...values, updatedAt: new Date() }).where(eq(mailProviders.key, key));
  await mailAuditLog('provider.secret_delete', g.user.id, key, { field });
  refresh(PATH);
  return { ok: true, message: field === 'api_key' ? 'Clé supprimée : le fournisseur est désactivé.' : 'Secret de webhook supprimé : les webhooks seront refusés.' };
}

export async function setProviderActiveAction(key: string, active: boolean): Promise<ActionResult> {
  const g = await guard('mail:settings');
  if ('error' in g) return g.error;
  if (!canManageSecrets(g.user.role)) return { ok: false, message: 'Réservé aux administrateurs.' };
  if (!PROVIDER_KEYS.includes(key)) return { ok: false, message: 'Fournisseur inconnu.' };
  if (active && key === 'resend') {
    const row = await getProviderRow(key);
    if (!row?.apiKeyEncrypted) return { ok: false, message: 'Définissez d’abord la clé API.' };
    if (!row.fromEmail) return { ok: false, message: 'Définissez d’abord l’adresse d’expédition.' };
  }
  await db.insert(mailProviders).values({ key, active }).onConflictDoUpdate({ target: mailProviders.key, set: { active, updatedAt: new Date() } });
  await mailAuditLog(active ? 'provider.enable' : 'provider.disable', g.user.id, key);
  refresh(PATH);
  return { ok: true, message: active ? 'Fournisseur activé.' : 'Fournisseur désactivé : plus aucun envoi par ce fournisseur.' };
}

/** Test de connexion : lecture seule chez le fournisseur, aucun e-mail envoyé. */
export async function testProviderAction(key: string): Promise<ActionResult> {
  const g = await guard('mail:settings');
  if ('error' in g) return g.error;
  const h = await loadProvider(key);
  if (!h) return { ok: false, message: 'Fournisseur non configuré (clé absente ou indéchiffrable).' };
  const row = await getProviderRow(key);
  const r = await h.provider.testConnection({ domain: row?.domain || undefined });
  await db.update(mailProviders).set({ lastTestAt: new Date(), lastTestOk: r.ok, lastTestMessage: r.message.slice(0, 500) }).where(eq(mailProviders.key, key));
  await mailAuditLog('provider.test', g.user.id, key, { ok: r.ok });
  refresh(PATH);
  return { ok: r.ok, message: r.message };
}

/* ───────────── Champs personnalisés ───────────── */

export async function saveCustomFieldAction(id: string | null, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:settings');
  if ('error' in g) return g.error;
  const label = str(fd, 'label');
  if (label.length < 2) return { ok: false, message: 'Libellé trop court.' };
  const key = id ? null : normalizeHeader(str(fd, 'key') || label).replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '').slice(0, 40);
  const reserved = new Set([...CONTACT_FIELDS.flatMap((f) => [f.key, f.variable ?? '']), ...SYSTEM_VARIABLES.map((v) => v.key)]);
  if (key !== null && (!/^[a-z][a-z0-9_]{1,39}$/.test(key) || reserved.has(key))) return { ok: false, message: 'Clé invalide ou réservée (lettres minuscules, chiffres, « _ »).' };
  const type = ['text', 'number', 'date', 'url'].includes(str(fd, 'type')) ? str(fd, 'type') : 'text';
  const values = { label: label.slice(0, 100), type, fallback: str(fd, 'fallback').slice(0, 300), active: id ? bool(fd, 'active') : true, position: Number(str(fd, 'position')) || 0 };
  try {
    if (id) {
      if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
      await db.update(mailCustomFields).set(values).where(eq(mailCustomFields.id, id));
    } else await db.insert(mailCustomFields).values({ ...values, key: key! });
  } catch {
    return { ok: false, message: 'Un champ porte déjà cette clé.' };
  }
  refresh(PATH);
  return { ok: true, message: id ? 'Champ enregistré.' : `Champ créé : variable {{${key}}}.` };
}

export async function deleteCustomFieldAction(id: string): Promise<ActionResult> {
  const g = await guard('mail:settings');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  await db.delete(mailCustomFields).where(eq(mailCustomFields.id, id));
  refresh(PATH);
  return { ok: true, message: 'Champ supprimé (les valeurs déjà saisies restent stockées sur les fiches).' };
}

/** Fournisseur de simulation : utile pour essayer une campagne de bout en bout sans envoi réel. */
export async function setupSimulationAction(): Promise<ActionResult> {
  const g = await guard('mail:settings');
  if ('error' in g) return g.error;
  await db.insert(mailProviders).values({ key: 'simulation', active: true, fromName: 'Simulation', fromEmail: 'simulation@example.invalid' }).onConflictDoUpdate({ target: mailProviders.key, set: { active: true, updatedAt: new Date() } });
  refresh(PATH);
  return { ok: true, message: 'Fournisseur de simulation activé : aucun e-mail réel ne sera envoyé par lui.' };
}
