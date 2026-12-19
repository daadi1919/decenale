/**
 * Opérations de campagne indépendantes de Next.js : récapitulatif avant activation et
 * activation (figement de la version du modèle et de l'audience dans la file d'attente).
 */
import { and, eq, inArray } from 'drizzle-orm';
import { mailCampaigns, mailMessages, mailTemplates, mailTemplateVersions, type MailCampaign } from '@/lib/db/schema';
import type { MailSettings } from '../config';
import { effectiveWindow, estimateEnd } from '../schedule';
import { isValidEmail } from '../text';
import type { Db } from './db';
import { campaignListIds, computeAudience, enqueueAudience, type AudienceSummary } from './audience';
import { readCounters } from './quota';
import { keysFor, limitsFor, type ProviderHandle } from './tick';

export interface CampaignRecap {
  audience: AudienceSummary;
  excludedTotal: number;
  template: { id: string; name: string; version: number; subject: string } | null;
  sender: string;
  dailyRemaining: number;
  monthlyRemaining: number | null;
  perDay: number;
  estimatedEnd: Date | null;
  endTruncated: boolean;
  problems: string[];
}

export async function campaignRecap(db: Db, c: MailCampaign, settings: MailSettings, h: ProviderHandle | null, now: Date): Promise<CampaignRecap> {
  const listIds = await campaignListIds(db, c.id);
  const audience = await computeAudience(db, { listIds, requiresOptIn: h?.provider.requiresExplicitOptIn ?? true, now });
  const problems: string[] = [];
  const [tpl] = c.templateId ? await db.select().from(mailTemplates).where(eq(mailTemplates.id, c.templateId)) : [];
  if (!listIds.length) problems.push('Aucune liste de contacts associée.');
  if (!tpl) problems.push('Aucun modèle d’e-mail associé.');
  else if (tpl.status !== 'active') problems.push('Le modèle doit être actif.');
  else if (tpl.currentVersion < 1) problems.push('Le modèle n’a aucune version enregistrée.');
  if (!h) problems.push(`Fournisseur « ${c.providerKey} » non configuré.`);
  else if (!h.active) problems.push(`Fournisseur « ${h.provider.label} » inactif.`);
  if (!isValidEmail(c.fromEmail)) problems.push('Adresse d’expédition invalide.');
  if (c.replyTo && !isValidEmail(c.replyTo)) problems.push('Adresse de réponse invalide.');
  if (c.endAt && c.endAt <= now) problems.push('La date de fin est dépassée.');
  if (!settings.general.companyName || !settings.general.legalAddress) problems.push('Renseignez le nom et l’adresse légale de l’entreprise (configuration) : ils figurent obligatoirement dans chaque e-mail.');
  if (!audience.authorized.length) problems.push('Aucun destinataire autorisé.');
  let dailyRemaining = 0;
  let monthlyRemaining: number | null = null;
  if (h) {
    const keys = keysFor({ settings }, h, now, c.id);
    const rows = await readCounters(db, [keys.business, keys.providerDay, keys.providerMonth]);
    const biz = rows.find((r) => r.key === keys.business)?.count ?? 0;
    const day = rows.find((r) => r.key === keys.providerDay);
    const month = rows.find((r) => r.key === keys.providerMonth);
    const limits = limitsFor(settings, h, c.dailyLimit);
    dailyRemaining = Math.max(0, settings.sending.dailyLimit - biz);
    if (limits.providerDailyCap > 0) dailyRemaining = Math.min(dailyRemaining, Math.max(0, limits.providerDailyCap - Math.max((day?.count ?? 0) + limits.reservedOther, day?.observed ?? 0)));
    if (day?.exhausted) dailyRemaining = 0;
    const caps = [limits.monthly, limits.providerMonthlyCap].filter((x) => x > 0);
    if (caps.length) monthlyRemaining = month?.exhausted ? 0 : Math.max(0, Math.min(...caps) - Math.max(month?.count ?? 0, month?.observed ?? 0));
  }
  const perDay = Math.min(settings.sending.dailyLimit, c.dailyLimit || Infinity, h && h.planDailyCap > 0 ? h.planDailyCap - settings.sending.reservedForOtherSends : Infinity);
  const window = effectiveWindow(c, { days: settings.sending.days, start: settings.sending.start, end: settings.sending.end });
  const est = estimateEnd({ remaining: audience.authorized.length, perDay: Number.isFinite(perDay) ? perDay : audience.authorized.length, start: c.startAt && c.startAt > now ? c.startAt : now, tz: settings.sending.timezone, window, endAt: c.endAt });
  if (est.truncated) problems.push('La date de fin interviendra avant l’envoi complet : les destinataires restants ne recevront rien.');
  return {
    audience,
    excludedTotal: Object.values(audience.excluded).reduce((a, b) => a + (b ?? 0), 0),
    template: tpl ? { id: tpl.id, name: tpl.name, version: tpl.currentVersion, subject: tpl.subject } : null,
    sender: c.fromName ? `${c.fromName} <${c.fromEmail}>` : c.fromEmail,
    dailyRemaining,
    monthlyRemaining,
    perDay: Number.isFinite(perDay) ? perDay : 0,
    estimatedEnd: est.date,
    endTruncated: est.truncated,
    // Ce problème n'empêche pas l'activation (information seulement).
    problems,
  };
}

export const BLOCKING = (p: string) => !p.startsWith('La date de fin interviendra');

/** Active une campagne : version du modèle figée, audience mise en file. Aucun envoi immédiat. */
export async function activateCampaign(db: Db, c: MailCampaign, opts: { settings: MailSettings; handle: ProviderHandle | null; userId: string | null; now: Date }): Promise<{ ok: true; queued: number; status: 'active' | 'scheduled' } | { ok: false; problems: string[] }> {
  if (c.status !== 'draft') return { ok: false, problems: ['Seule une campagne en brouillon peut être activée.'] };
  const recap = await campaignRecap(db, c, opts.settings, opts.handle, opts.now);
  const blocking = recap.problems.filter(BLOCKING);
  if (blocking.length) return { ok: false, problems: blocking };
  const [version] = await db
    .select()
    .from(mailTemplateVersions)
    .where(and(eq(mailTemplateVersions.templateId, recap.template!.id), eq(mailTemplateVersions.version, recap.template!.version)));
  if (!version) return { ok: false, problems: ['Version du modèle introuvable.'] };
  const status = c.startAt && c.startAt > opts.now ? 'scheduled' : 'active';
  const queued = await db.transaction(async (tx) => {
    const [locked] = await tx
      .update(mailCampaigns)
      .set({ status, templateVersionId: version.id, confirmedAt: opts.now, confirmedById: opts.userId, audienceBuiltAt: opts.now, pauseReason: null, lastError: null, updatedAt: opts.now })
      .where(and(eq(mailCampaigns.id, c.id), eq(mailCampaigns.status, 'draft')))
      .returning({ id: mailCampaigns.id });
    if (!locked) throw new Error('La campagne a été modifiée entre-temps.');
    return enqueueAudience(tx, { campaignId: c.id, providerKey: c.providerKey, templateVersionId: version.id, authorized: recap.audience.authorized, scheduledFor: c.startAt && c.startAt > opts.now ? c.startAt : opts.now });
  });
  return { ok: true, queued, status };
}

/** Applique explicitement la dernière version du modèle aux messages pas encore envoyés. */
export async function applyLatestVersion(db: Db, c: MailCampaign): Promise<number> {
  if (!c.templateId) return 0;
  const [tpl] = await db.select().from(mailTemplates).where(eq(mailTemplates.id, c.templateId));
  if (!tpl || tpl.currentVersion < 1) return 0;
  const [version] = await db.select().from(mailTemplateVersions).where(and(eq(mailTemplateVersions.templateId, tpl.id), eq(mailTemplateVersions.version, tpl.currentVersion)));
  if (!version) return 0;
  await db.update(mailCampaigns).set({ templateVersionId: version.id, updatedAt: new Date() }).where(eq(mailCampaigns.id, c.id));
  // Les messages jamais tentés seront rendus avec la nouvelle version ; ceux déjà tentés gardent
  // leur contenu figé (la clé d'idempotence l'exige).
  const rows = await db
    .update(mailMessages)
    .set({ templateVersionId: version.id, subject: null, html: null, text: null, updatedAt: new Date() })
    .where(and(eq(mailMessages.campaignId, c.id), inArray(mailMessages.status, ['pending']), eq(mailMessages.attempts, 0)))
    .returning({ id: mailMessages.id });
  return rows.length;
}
