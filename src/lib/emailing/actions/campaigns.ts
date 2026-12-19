'use server';

import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { mailCampaignLists, mailCampaigns, mailLists, mailMessages, mailTemplates, type MailCampaign } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { canCampaign } from '../config';
import { PROVIDER_KEYS } from '../providers/registry';
import { parseHm } from '../schedule';
import { isValidEmail } from '../text';
import { activateCampaign, applyLatestVersion } from '../engine/campaign';
import { releaseQuota } from '../engine/quota';
import { getMailSettings, loadProvider, mailAuditLog } from '../server';
import { all, bool, errMessage, guard, int, refresh, str, tickAfterResponse, uuid } from './common';

const schema = z.object({
  name: z.string().trim().min(2, { error: 'Nom trop court.' }).max(150),
  description: z.string().trim().max(2000),
  providerKey: z.enum(PROVIDER_KEYS as [string, ...string[]]),
  fromName: z.string().trim().max(120),
  fromEmail: z.string().trim().max(254),
  replyTo: z.string().trim().max(254),
});

/** Date « AAAA-MM-JJTHH:MM » saisie en heure de Paris → Date. */
function parisDate(v: string): Date | null | 'invalid' {
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v);
  if (!m) return 'invalid';
  const guess = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!));
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(guess);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asParis = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return new Date(guess.getTime() - (asParis - guess.getTime()));
}

async function load(id: string): Promise<MailCampaign | null> {
  if (!uuid.safeParse(id).success) return null;
  const [c] = await db.select().from(mailCampaigns).where(eq(mailCampaigns.id, id));
  return c ?? null;
}

export async function saveCampaignAction(id: string | null, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:campaigns');
  if ('error' in g) return g.error;
  const parsed = schema.safeParse({ name: str(fd, 'name'), description: str(fd, 'description'), providerKey: str(fd, 'providerKey'), fromName: str(fd, 'fromName'), fromEmail: str(fd, 'fromEmail'), replyTo: str(fd, 'replyTo') });
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join('.')} : ${i.message}`) };
  const cur = id ? await load(id) : null;
  if (id && !cur) return { ok: false, message: 'Campagne introuvable.' };
  if (cur && !canCampaign('edit', cur.status)) return { ok: false, message: 'Cette campagne ne peut plus être modifiée.' };
  const errors: string[] = [];
  const p = parsed.data;
  if (p.fromEmail && !isValidEmail(p.fromEmail)) errors.push('Adresse d’expédition invalide.');
  if (p.replyTo && !isValidEmail(p.replyTo)) errors.push('Adresse de réponse invalide.');
  const startAt = parisDate(str(fd, 'startAt'));
  const endAt = parisDate(str(fd, 'endAt'));
  if (startAt === 'invalid' || endAt === 'invalid') errors.push('Date invalide.');
  if (startAt instanceof Date && endAt instanceof Date && endAt <= startAt) errors.push('La date de fin doit suivre la date de début.');
  const windowStart = str(fd, 'windowStart');
  const windowEnd = str(fd, 'windowEnd');
  if ((windowStart && parseHm(windowStart) === null) || (windowEnd && parseHm(windowEnd) === null)) errors.push('Plage horaire invalide (HH:MM).');
  const dailyLimit = int(fd, 'dailyLimit');
  if (Number.isNaN(dailyLimit) || (dailyLimit !== null && dailyLimit < 1)) errors.push('Limite quotidienne invalide.');
  const priority = int(fd, 'priority') ?? 0;
  if (Number.isNaN(priority) || priority < -10 || priority > 10) errors.push('Priorité entre -10 et 10.');
  const templateId = uuid.safeParse(str(fd, 'templateId')).success ? str(fd, 'templateId') : null;
  const listIds = all(fd, 'listIds').filter((x) => uuid.safeParse(x).success);
  if (errors.length) return { ok: false, errors };
  const s = await getMailSettings();
  const values = {
    ...p,
    templateId,
    startAt: startAt as Date | null,
    endAt: endAt as Date | null,
    sendDays: all(fd, 'sendDays').map(Number).filter((d) => d >= 1 && d <= 7),
    windowStart,
    windowEnd,
    dailyLimit: dailyLimit as number | null,
    priority: priority as number,
    updatedAt: new Date(),
  };
  if (values.dailyLimit && values.dailyLimit > s.sending.dailyLimit) values.dailyLimit = s.sending.dailyLimit;
  try {
    const cid = await db.transaction(async (tx) => {
      let campaignId = cur?.id;
      if (campaignId) {
        // Après lancement, le modèle et l'audience sont figés : seuls les réglages d'envoi changent.
        const frozen = cur!.status !== 'draft';
        await tx.update(mailCampaigns).set(frozen ? { name: values.name, description: values.description, endAt: values.endAt, sendDays: values.sendDays, windowStart, windowEnd, dailyLimit: values.dailyLimit, priority: values.priority, updatedAt: values.updatedAt } : values).where(eq(mailCampaigns.id, campaignId));
        if (frozen) return campaignId;
      } else campaignId = (await tx.insert(mailCampaigns).values({ ...values, createdById: g.user.id }).returning({ id: mailCampaigns.id }))[0]!.id;
      await tx.delete(mailCampaignLists).where(eq(mailCampaignLists.campaignId, campaignId));
      const valid = listIds.length ? (await tx.select({ id: mailLists.id }).from(mailLists).where(inArray(mailLists.id, listIds))).map((l) => l.id) : [];
      if (valid.length) await tx.insert(mailCampaignLists).values(valid.map((listId) => ({ campaignId: campaignId!, listId })));
      return campaignId;
    });
    refresh('/admin/emailing/campagnes', `/admin/emailing/campagnes/${cid}`);
    return { ok: true, message: 'Campagne enregistrée.', id: id ? undefined : cid };
  } catch (err) {
    return { ok: false, message: errMessage(err) };
  }
}

/** Activation : récapitulatif vérifié + confirmation explicite. Aucun envoi immédiat sans tranche. */
export async function activateCampaignAction(id: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:send');
  if ('error' in g) return g.error;
  const c = await load(id);
  if (!c) return { ok: false, message: 'Campagne introuvable.' };
  if (!bool(fd, 'confirmRecap') || !bool(fd, 'confirmConsent')) return { ok: false, message: 'Cochez les deux confirmations avant d’activer la campagne.' };
  const s = await getMailSettings();
  if (!s.enabled) return { ok: false, message: 'Le module est désactivé (Configuration) : activez-le avant de lancer une campagne.' };
  const handle = await loadProvider(c.providerKey);
  try {
    const r = await activateCampaign(db, c, { settings: s, handle, userId: g.user.id, now: new Date() });
    if (!r.ok) return { ok: false, errors: r.problems };
    await mailAuditLog('campaigns.activate', g.user.id, id, { queued: r.queued, provider: c.providerKey, real: handle?.provider.real ?? false });
    if (r.status === 'active' && bool(fd, 'startNow')) tickAfterResponse();
    refresh('/admin/emailing/campagnes', `/admin/emailing/campagnes/${id}`);
    return { ok: true, message: `${r.queued} message(s) mis en file. ${r.status === 'scheduled' ? 'Envoi à la date programmée.' : 'Les envois suivent les quotas et la plage horaire.'}` };
  } catch (err) {
    return { ok: false, message: errMessage(err) };
  }
}

async function transition(id: string, action: 'pause' | 'resume' | 'cancel' | 'archive', perm: 'mail:send' | 'mail:campaigns'): Promise<ActionResult> {
  const g = await guard(perm);
  if ('error' in g) return g.error;
  const c = await load(id);
  if (!c) return { ok: false, message: 'Campagne introuvable.' };
  if (!canCampaign(action, c.status)) return { ok: false, message: 'Action impossible dans l’état actuel de la campagne.' };
  const now = new Date();
  if (action === 'pause') {
    // Statut changé de façon atomique : un message déjà réclamé est remis en file par le moteur.
    await db.update(mailCampaigns).set({ status: 'paused', pauseReason: 'manual', updatedAt: now }).where(and(eq(mailCampaigns.id, id), eq(mailCampaigns.status, c.status)));
  } else if (action === 'resume') {
    const s = await getMailSettings();
    if (!s.enabled) return { ok: false, message: 'Le module est désactivé.' };
    const status = c.startAt && c.startAt > now ? 'scheduled' : 'active';
    await db.update(mailCampaigns).set({ status, pauseReason: null, lastError: null, updatedAt: now }).where(and(eq(mailCampaigns.id, id), eq(mailCampaigns.status, c.status)));
  } else if (action === 'cancel') {
    await db.transaction(async (tx) => {
      await tx.update(mailCampaigns).set({ status: 'cancelled', completedAt: now, updatedAt: now }).where(eq(mailCampaigns.id, id));
      const pending = await tx.update(mailMessages).set({ status: 'cancelled', processedAt: now, updatedAt: now }).where(and(eq(mailMessages.campaignId, id), eq(mailMessages.status, 'pending'))).returning({ q: mailMessages.quotaDay });
      for (const p of pending) await releaseQuota(tx, p.q);
    });
  } else {
    await db.update(mailCampaigns).set({ archivedAt: now, updatedAt: now }).where(eq(mailCampaigns.id, id));
  }
  await mailAuditLog(`campaigns.${action}`, g.user.id, id);
  refresh('/admin/emailing/campagnes', `/admin/emailing/campagnes/${id}`);
  const labels = { pause: 'Campagne mise en pause : aucun nouvel envoi.', resume: 'Campagne reprise.', cancel: 'Campagne annulée : envois en attente annulés.', archive: 'Campagne archivée.' };
  return { ok: true, message: labels[action] };
}

export const pauseCampaignAction = async (id: string) => transition(id, 'pause', 'mail:send');
export const resumeCampaignAction = async (id: string) => transition(id, 'resume', 'mail:send');
export const cancelCampaignAction = async (id: string) => transition(id, 'cancel', 'mail:send');
export const archiveCampaignAction = async (id: string) => transition(id, 'archive', 'mail:campaigns');

export async function duplicateCampaignAction(id: string): Promise<ActionResult> {
  const g = await guard('mail:campaigns');
  if ('error' in g) return g.error;
  const c = await load(id);
  if (!c) return { ok: false, message: 'Campagne introuvable.' };
  const lists = await db.select().from(mailCampaignLists).where(eq(mailCampaignLists.campaignId, id));
  const newId = await db.transaction(async (tx) => {
    const [n] = await tx
      .insert(mailCampaigns)
      .values({ name: `${c.name} (copie)`, description: c.description, templateId: c.templateId, providerKey: c.providerKey, fromName: c.fromName, fromEmail: c.fromEmail, replyTo: c.replyTo, sendDays: c.sendDays, windowStart: c.windowStart, windowEnd: c.windowEnd, dailyLimit: c.dailyLimit, priority: c.priority, createdById: g.user.id })
      .returning({ id: mailCampaigns.id });
    if (lists.length) await tx.insert(mailCampaignLists).values(lists.map((l) => ({ campaignId: n!.id, listId: l.listId })));
    return n!.id;
  });
  refresh('/admin/emailing/campagnes');
  return { ok: true, message: 'Campagne dupliquée (brouillon).', id: newId };
}

export async function deleteCampaignAction(id: string): Promise<ActionResult> {
  const g = await guard('mail:campaigns');
  if ('error' in g) return g.error;
  const c = await load(id);
  if (!c) return { ok: false, message: 'Campagne introuvable.' };
  if (c.status !== 'draft') return { ok: false, message: 'Seul un brouillon peut être supprimé ; archivez les autres campagnes.' };
  await db.delete(mailCampaigns).where(eq(mailCampaigns.id, id));
  refresh('/admin/emailing/campagnes');
  return { ok: true, message: 'Brouillon supprimé.' };
}

/** Validation explicite : applique la dernière version du modèle aux messages pas encore tentés. */
export async function applyLatestVersionAction(id: string): Promise<ActionResult> {
  const g = await guard('mail:send');
  if ('error' in g) return g.error;
  const c = await load(id);
  if (!c || c.status === 'draft' || c.status === 'completed' || c.status === 'cancelled') return { ok: false, message: 'Action impossible pour cette campagne.' };
  const [t] = c.templateId ? await db.select().from(mailTemplates).where(eq(mailTemplates.id, c.templateId)) : [];
  if (!t || t.status !== 'active') return { ok: false, message: 'Le modèle doit être actif.' };
  const n = await applyLatestVersion(db, c);
  await mailAuditLog('campaigns.apply_version', g.user.id, id, { version: t.currentVersion, messages: n });
  refresh(`/admin/emailing/campagnes/${id}`);
  return { ok: true, message: `Version ${t.currentVersion} appliquée à ${n} message(s) non encore envoyé(s).` };
}

/** Lance une tranche du moteur immédiatement (en plus de la planification). */
export async function runNowAction(): Promise<ActionResult> {
  const g = await guard('mail:send');
  if ('error' in g) return g.error;
  tickAfterResponse();
  return { ok: true, message: 'Traitement lancé en arrière-plan (quotas et plage horaire respectés).' };
}
