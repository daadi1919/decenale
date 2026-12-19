/**
 * Moteur d'envoi : une « tranche » de traitement, déclenchée par la planification (Vercel
 * Schedules → /api/emailing/tick), par le worker externe ou par l'administration.
 * Aucune boucle permanente : chaque tranche s'arrête avant sa limite de durée ; la progression
 * est entièrement en base (file mail_messages), donc conservée après redémarrage ou redéploiement.
 *
 * Garanties :
 * - réservation atomique des quotas avant chaque appel (verrou transactionnel) ;
 * - réclamation des messages par FOR UPDATE SKIP LOCKED : deux exécutions simultanées ne
 *   traitent jamais le même message ;
 * - clé d'idempotence stable par message, contenu figé au premier essai : une nouvelle tentative
 *   envoie la même requête et le fournisseur la déduplique (24 h chez Resend) ;
 * - aucune nouvelle tentative automatique au-delà de cette fenêtre si l'acceptation est incertaine ;
 * - éligibilité et statut de la campagne revérifiés juste avant l'appel.
 */
import { and, asc, desc, eq, inArray, isNull, lte, lt, or, sql } from 'drizzle-orm';
import { mailCampaigns, mailContacts, mailCustomFields, mailMessages, mailSuppressions, mailTemplateVersions, type MailCampaign, type MailMessage } from '@/lib/db/schema';
import type { MailSettings } from '../config';
import { effectiveWindow, inWindow, pacedTarget, quotaKeys } from '../schedule';
import type { EmailProvider, OutgoingEmail } from '../providers/types';
import type { Db } from './db';
import { checkEligibility, INELIGIBLE_LABELS } from './eligibility';
import { evaluateQuota, markExhausted, QUOTA_SCOPE_LABELS, readCounters, recordObserved, releaseQuota, reserveQuota, serializeKeys, type QuotaKeys, type QuotaLimits, type QuotaScope } from './quota';
import { renderMessage } from './render';

/** Au-delà, la clé d'idempotence n'est plus garantie chez le fournisseur (24 h chez Resend). */
export const IDEMPOTENCY_WINDOW_MS = 23 * 3600_000;
/** Un message « en cours » depuis plus longtemps est considéré comme interrompu. */
export const STALE_LOCK_MS = 10 * 60_000;

export interface ProviderHandle {
  provider: EmailProvider;
  active: boolean;
  planDailyCap: number;
  planMonthlyCap: number;
}

export interface EngineDeps {
  db: Db;
  settings: MailSettings;
  workerId: string;
  /** Instant (ms) au-delà duquel la tranche s'arrête. */
  deadline: number;
  now(): Date;
  getProvider(key: string): Promise<ProviderHandle | null>;
  unsubscribeUrl(messageId: string): string;
  /** URL de désinscription en un clic (en-tête List-Unsubscribe, requête POST). */
  oneClickUrl(messageId: string): string;
  quoteUrl: string;
  sleep?(ms: number): Promise<void>;
  /** Plafond d'envois par tranche (sécurité). */
  maxPerTick?: number;
  log?(level: 'info' | 'warn' | 'error', message: string, data?: Record<string, unknown>): void;
}

export interface TickReport {
  recovered: number;
  sent: number;
  failed: number;
  cancelled: number;
  postponed: number;
  uncertain: number;
  completed: number;
  stopped: string | null;
}

type Outcome = 'sent' | 'failed' | 'cancelled' | 'postponed' | 'uncertain' | 'retry' | 'empty' | 'paused' | 'paced' | 'global_paced' | { quota: QuotaScope } | 'rate_limited' | 'provider_error' | 'provider_quota';

export function limitsFor(settings: MailSettings, h: ProviderHandle, campaignDaily?: number | null): QuotaLimits {
  return {
    businessDaily: settings.sending.dailyLimit,
    monthly: settings.sending.monthlyLimit,
    providerDailyCap: h.planDailyCap,
    providerMonthlyCap: h.planMonthlyCap,
    reservedOther: settings.sending.reservedForOtherSends,
    campaignDaily: campaignDaily ?? null,
  };
}

export function keysFor(d: { settings: MailSettings }, h: ProviderHandle, now: Date, campaignId?: string): QuotaKeys {
  const k = quotaKeys(now, d.settings.sending.timezone, h.provider.key, h.provider.quotaTimeZone);
  return { business: k.business, providerDay: k.providerDay, providerMonth: k.providerMonth, ...(campaignId ? { campaign: k.campaign(campaignId) } : {}) };
}

const globalWindow = (s: MailSettings) => ({ days: s.sending.days, start: s.sending.start, end: s.sending.end });

/* ───────────── Reprise après interruption ───────────── */

export async function recoverStale(d: EngineDeps): Promise<number> {
  const now = d.now();
  const stale = await d.db
    .select()
    .from(mailMessages)
    .where(and(eq(mailMessages.status, 'processing'), or(isNull(mailMessages.lockedAt), lt(mailMessages.lockedAt, new Date(now.getTime() - STALE_LOCK_MS)))));
  for (const m of stale) {
    const within = m.firstAttemptAt && now.getTime() - m.firstAttemptAt.getTime() < IDEMPOTENCY_WINDOW_MS;
    if (within && m.attempts < d.settings.sending.maxAttempts) {
      // Interrompu (redéploiement, délai dépassé) : la nouvelle tentative réutilise la même clé.
      await d.db.update(mailMessages).set({ status: 'pending', lockedBy: null, lockedAt: null, nextAttemptAt: now, lastError: 'Traitement interrompu : nouvelle tentative avec la même clé d’idempotence.' }).where(and(eq(mailMessages.id, m.id), eq(mailMessages.status, 'processing')));
      await releaseQuota(d.db, m.quotaDay);
    } else {
      await d.db
        .update(mailMessages)
        .set({ status: 'uncertain', lockedBy: null, lockedAt: null, processedAt: now, lastError: 'Traitement interrompu : acceptation par le fournisseur à vérifier avant tout nouvel envoi.' })
        .where(and(eq(mailMessages.id, m.id), eq(mailMessages.status, 'processing')));
    }
  }
  return stale.length;
}

/* ───────────── Transitions des campagnes ───────────── */

async function setCampaign(d: EngineDeps, id: string, values: Partial<MailCampaign>, onlyIf?: string[]) {
  await d.db
    .update(mailCampaigns)
    .set({ ...values, updatedAt: d.now() })
    .where(onlyIf ? and(eq(mailCampaigns.id, id), inArray(mailCampaigns.status, onlyIf as MailCampaign['status'][])) : eq(mailCampaigns.id, id));
}

export async function completeIfDone(d: EngineDeps, campaignId: string): Promise<boolean> {
  const [open] = await d.db
    .select({ n: sql<number>`count(*)::int` })
    .from(mailMessages)
    .where(and(eq(mailMessages.campaignId, campaignId), inArray(mailMessages.status, ['pending', 'processing'])));
  if ((open?.n ?? 0) > 0) return false;
  const done = await d.db
    .update(mailCampaigns)
    .set({ status: 'completed', completedAt: d.now(), pauseReason: null, updatedAt: d.now() })
    .where(and(eq(mailCampaigns.id, campaignId), inArray(mailCampaigns.status, ['active', 'waiting_quota'])))
    .returning({ id: mailCampaigns.id });
  return done.length > 0;
}

export async function advanceCampaigns(d: EngineDeps): Promise<number> {
  const now = d.now();
  let completed = 0;
  // Programmées arrivées à échéance.
  await d.db
    .update(mailCampaigns)
    .set({ status: 'active', updatedAt: now })
    .where(and(eq(mailCampaigns.status, 'scheduled'), or(isNull(mailCampaigns.startAt), lte(mailCampaigns.startAt, now))));
  // Date de fin dépassée : les envois restants sont annulés.
  const ended = await d.db
    .select({ id: mailCampaigns.id })
    .from(mailCampaigns)
    .where(and(inArray(mailCampaigns.status, ['active', 'waiting_quota', 'scheduled', 'paused']), lt(mailCampaigns.endAt, now)));
  for (const c of ended) {
    await d.db
      .update(mailMessages)
      .set({ status: 'cancelled', lastError: 'Date de fin de la campagne atteinte.', updatedAt: now })
      .where(and(eq(mailMessages.campaignId, c.id), eq(mailMessages.status, 'pending')));
    await setCampaign(d, c.id, { status: 'completed', completedAt: now, pauseReason: null });
    completed++;
  }
  // Reprise automatique : uniquement les campagnes suspendues pour cause de quota.
  const waiting = await d.db.select().from(mailCampaigns).where(eq(mailCampaigns.status, 'waiting_quota'));
  for (const c of waiting) {
    const h = await d.getProvider(c.providerKey);
    if (!h || !h.active) continue;
    const keys = keysFor(d, h, now, c.id);
    const rows = await readCounters(d.db, [keys.business, keys.providerDay, keys.providerMonth, keys.campaign!]);
    if (evaluateQuota(rows, keys, limitsFor(d.settings, h, c.dailyLimit)).ok) await setCampaign(d, c.id, { status: 'active', pauseReason: null, lastError: null }, ['waiting_quota']);
  }
  const active = await d.db.select({ id: mailCampaigns.id }).from(mailCampaigns).where(inArray(mailCampaigns.status, ['active', 'waiting_quota']));
  for (const c of active) if (await completeIfDone(d, c.id)) completed++;
  return completed;
}

/* ───────────── Envoi d'un message ───────────── */

async function revert(d: EngineDeps, m: MailMessage, values: Partial<MailMessage> = {}) {
  await d.db
    .update(mailMessages)
    .set({ status: 'pending', lockedBy: null, lockedAt: null, attempts: Math.max(0, m.attempts - 1), quotaDay: null, ...values, updatedAt: d.now() })
    .where(eq(mailMessages.id, m.id));
  await releaseQuota(d.db, m.quotaDay);
}

async function finish(d: EngineDeps, m: MailMessage, values: Partial<MailMessage>, release: boolean) {
  await d.db
    .update(mailMessages)
    .set({ lockedBy: null, lockedAt: null, processedAt: d.now(), ...values, updatedAt: d.now() })
    .where(eq(mailMessages.id, m.id));
  if (release) await releaseQuota(d.db, m.quotaDay);
}

async function claim(d: EngineDeps, c: MailCampaign, h: ProviderHandle, now: Date): Promise<{ message: MailMessage } | { empty: true } | { quota: QuotaScope }> {
  const keys = keysFor(d, h, now, c.id);
  let scope: QuotaScope | null = null;
  try {
    return await d.db.transaction(async (tx) => {
      const [m] = await tx
        .select({ id: mailMessages.id })
        .from(mailMessages)
        .innerJoin(mailCampaigns, eq(mailCampaigns.id, mailMessages.campaignId))
        .where(
          and(
            eq(mailMessages.campaignId, c.id),
            eq(mailCampaigns.status, 'active'),
            eq(mailMessages.status, 'pending'),
            lte(mailMessages.scheduledFor, now),
            or(isNull(mailMessages.nextAttemptAt), lte(mailMessages.nextAttemptAt, now)),
          ),
        )
        .orderBy(asc(mailMessages.createdAt))
        .limit(1)
        .for('update', { of: mailMessages, skipLocked: true });
      if (!m) return { empty: true as const };
      const q = await reserveQuota(tx, keys, limitsFor(d.settings, h, c.dailyLimit));
      if (!q.ok) {
        scope = q.scope;
        tx.rollback();
      }
      const [claimed] = await tx
        .update(mailMessages)
        .set({
          status: 'processing',
          lockedBy: d.workerId,
          lockedAt: now,
          attempts: sql`${mailMessages.attempts} + 1`,
          firstAttemptAt: sql`coalesce(${mailMessages.firstAttemptAt}, ${now.toISOString()}::timestamptz)`,
          quotaDay: serializeKeys(keys),
          updatedAt: now,
        })
        .where(eq(mailMessages.id, m.id))
        .returning();
      return { message: claimed! };
    });
  } catch (err) {
    if (scope) return { quota: scope };
    throw err;
  }
}

export function buildOutgoing(c: { fromName: string; fromEmail: string; replyTo: string; id: string | null }, content: { subject: string; html: string; text: string }, to: string, oneClickUrl: string, messageId: string): OutgoingEmail {
  const from = c.fromName ? `${c.fromName.replace(/[<>"]/g, '')} <${c.fromEmail}>` : c.fromEmail;
  return {
    from,
    to,
    replyTo: c.replyTo || undefined,
    subject: content.subject,
    html: content.html,
    text: content.text,
    // Désinscription en un clic (RFC 8058), en plus du lien visible dans le message.
    headers: { 'List-Unsubscribe': `<${oneClickUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    tags: [
      { name: 'campaign', value: (c.id ?? 'test').replace(/[^a-zA-Z0-9_-]/g, '') },
      { name: 'message', value: messageId.replace(/[^a-zA-Z0-9_-]/g, '') },
    ],
  };
}

async function processMessage(d: EngineDeps, c: MailCampaign, h: ProviderHandle, m: MailMessage): Promise<Outcome> {
  const now = d.now();
  // Mise en pause ou annulation pendant la réclamation : aucun envoi.
  const [fresh] = await d.db.select({ status: mailCampaigns.status }).from(mailCampaigns).where(eq(mailCampaigns.id, c.id));
  if (fresh?.status !== 'active') {
    await revert(d, m);
    return 'paused';
  }
  const [contact] = m.contactId ? await d.db.select().from(mailContacts).where(eq(mailContacts.id, m.contactId)) : [];
  if (contact && contact.emailNormalized !== m.toEmailNormalized) {
    await finish(d, m, { status: 'cancelled', lastError: 'Adresse du contact modifiée depuis la constitution de l’audience.' }, true);
    return 'cancelled';
  }
  const [sup] = await d.db.select({ id: mailSuppressions.id }).from(mailSuppressions).where(eq(mailSuppressions.emailNormalized, m.toEmailNormalized));
  const elig = checkEligibility({ contact: contact ?? null, suppressed: !!sup, requiresOptIn: h.provider.requiresExplicitOptIn, minDaysBetween: d.settings.sending.minDaysBetween, now });
  if (!elig.ok) {
    if (elig.reason === 'recent' && elig.retryAt) {
      await revert(d, m, { nextAttemptAt: elig.retryAt, lastError: INELIGIBLE_LABELS.recent });
      return 'postponed';
    }
    await finish(d, m, { status: elig.reason === 'suppressed' || elig.reason === 'refused' ? 'unsubscribed' : 'cancelled', lastError: INELIGIBLE_LABELS[elig.reason] }, true);
    return 'cancelled';
  }
  // Contenu figé au premier essai (même requête à chaque tentative).
  let content = m.subject && m.html && m.text ? { subject: m.subject, html: m.html, text: m.text } : null;
  if (!content) {
    const versionId = m.templateVersionId ?? c.templateVersionId;
    const [version] = versionId ? await d.db.select().from(mailTemplateVersions).where(eq(mailTemplateVersions.id, versionId)) : [];
    if (!version) {
      await finish(d, m, { status: 'failed', lastError: 'Version du modèle introuvable.' }, true);
      return 'failed';
    }
    const defs = await d.db.select({ key: mailCustomFields.key, fallback: mailCustomFields.fallback }).from(mailCustomFields).where(eq(mailCustomFields.active, true));
    const r = renderMessage({ version, contact: contact!, customDefs: defs, settings: d.settings, unsubscribeUrl: d.unsubscribeUrl(m.id), quoteUrl: d.quoteUrl });
    if (!r.ok) {
      await finish(d, m, { status: 'failed', lastError: `Variable non résolue : ${r.missing.join(', ')}. Ajoutez une valeur de remplacement.` }, true);
      return 'failed';
    }
    content = { subject: r.subject, html: r.html, text: r.text };
    await d.db.update(mailMessages).set(content).where(eq(mailMessages.id, m.id));
  }
  const email = buildOutgoing(c, content, m.toEmail, d.oneClickUrl(m.id), m.id);
  const res = await h.provider.send(email, m.idempotencyKey);
  const after = d.now();
  switch (res.kind) {
    case 'accepted': {
      await finish(d, m, { status: 'accepted', providerMessageId: res.providerMessageId, sentAt: after, lastError: null }, false);
      if (contact) await d.db.update(mailContacts).set({ lastSentAt: after, sentCount: sql`${mailContacts.sentCount} + 1` }).where(eq(mailContacts.id, contact.id));
      const keys = keysFor(d, h, after);
      if (res.usage?.daily) await recordObserved(d.db, keys.providerDay, res.usage.daily);
      if (res.usage?.monthly) await recordObserved(d.db, keys.providerMonth, res.usage.monthly);
      return 'sent';
    }
    case 'rate_limited':
      await revert(d, m, { nextAttemptAt: new Date(after.getTime() + res.retryAfterSec * 1000) });
      return 'rate_limited';
    case 'quota_exceeded': {
      const keys = keysFor(d, h, after);
      await markExhausted(d.db, res.scope === 'daily' ? keys.providerDay : keys.providerMonth);
      await revert(d, m, { lastError: res.message });
      return 'provider_quota';
    }
    case 'config_error':
      await revert(d, m, { lastError: res.message });
      await setCampaign(d, c.id, { status: 'error', pauseReason: 'configuration', lastError: `Fournisseur : ${res.message}` });
      return 'provider_error';
    case 'rejected':
      await finish(d, m, { status: 'failed', lastError: res.message }, true);
      return 'failed';
    case 'temporary': {
      const first = m.firstAttemptAt ?? now;
      const expired = after.getTime() - first.getTime() >= IDEMPOTENCY_WINDOW_MS;
      if (m.attempts >= d.settings.sending.maxAttempts || expired) {
        if (res.ambiguous) {
          // Acceptation incertaine : vérification humaine avant tout nouvel envoi.
          await finish(d, m, { status: 'uncertain', lastError: res.message }, false);
          return 'uncertain';
        }
        await finish(d, m, { status: 'failed', lastError: res.message }, true);
        return 'failed';
      }
      const delay = d.settings.sending.retryMinutes * 60_000 * 2 ** Math.max(0, m.attempts - 1);
      const next = new Date(Math.min(after.getTime() + delay, first.getTime() + IDEMPOTENCY_WINDOW_MS - 60_000));
      await d.db
        .update(mailMessages)
        .set({ status: 'pending', lockedBy: null, lockedAt: null, quotaDay: null, nextAttemptAt: next, lastError: res.message, updatedAt: after })
        .where(eq(mailMessages.id, m.id));
      await releaseQuota(d.db, m.quotaDay);
      return 'retry';
    }
  }
}

async function sendOne(d: EngineDeps, c: MailCampaign, h: ProviderHandle, counts: Map<string, number>): Promise<Outcome> {
  const now = d.now();
  const s = d.settings.sending;
  if (s.spread) {
    const keys = keysFor(d, h, now, c.id);
    const rows = await readCounters(d.db, [keys.business, keys.campaign!]);
    const bizUsed = rows.find((r) => r.key === keys.business)?.count ?? 0;
    if (bizUsed >= pacedTarget(s.dailyLimit, globalWindow(d.settings), now, s.timezone)) return 'global_paced';
    if (c.dailyLimit) {
      const used = rows.find((r) => r.key === keys.campaign)?.count ?? 0;
      if (used < c.dailyLimit && used >= pacedTarget(c.dailyLimit, effectiveWindow(c, globalWindow(d.settings)), now, s.timezone)) return 'paced';
    }
  }
  const claimed = await claim(d, c, h, now);
  if ('empty' in claimed) return 'empty';
  if ('quota' in claimed) return { quota: claimed.quota };
  counts.set(c.id, (counts.get(c.id) ?? 0) + 1);
  try {
    return await processMessage(d, c, h, claimed.message);
  } catch (err) {
    // Erreur inattendue après réclamation : le message reste « en cours » et sera repris
    // (même clé d'idempotence) ou signalé comme incertain par recoverStale.
    d.log?.('error', 'Erreur pendant l’envoi', { message: (err as Error).message, id: claimed.message.id });
    throw err;
  }
}

export async function runEmailingTick(d: EngineDeps): Promise<TickReport> {
  const report: TickReport = { recovered: 0, sent: 0, failed: 0, cancelled: 0, postponed: 0, uncertain: 0, completed: 0, stopped: null };
  report.recovered = await recoverStale(d);
  if (!d.settings.enabled) {
    report.stopped = 'Module désactivé : aucun envoi.';
    return report;
  }
  report.completed += await advanceCampaigns(d);
  const providers = new Map<string, ProviderHandle | null>();
  const provider = async (key: string) => {
    if (!providers.has(key)) providers.set(key, await d.getProvider(key));
    return providers.get(key)!;
  };
  const counts = new Map<string, number>();
  const skip = new Set<string>();
  const max = d.maxPerTick ?? 300;
  let processed = 0;
  const sleep = d.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  loop: while (Date.now() < d.deadline - 5000 && processed < max) {
    const now = d.now();
    const campaigns = (await d.db.select().from(mailCampaigns).where(eq(mailCampaigns.status, 'active')).orderBy(desc(mailCampaigns.priority), asc(mailCampaigns.createdAt))).filter(
      (c) => !skip.has(c.id) && inWindow(now, d.settings.sending.timezone, effectiveWindow(c, globalWindow(d.settings))),
    );
    if (!campaigns.length) break;
    // Priorité la plus haute d'abord ; à priorité égale, répartition équitable.
    const top = campaigns.filter((c) => c.priority === campaigns[0]!.priority);
    const c = top.sort((a, b) => (counts.get(a.id) ?? 0) - (counts.get(b.id) ?? 0))[0]!;
    const h = await provider(c.providerKey);
    if (!h || !h.active) {
      await setCampaign(d, c.id, { status: 'error', pauseReason: 'configuration', lastError: `Fournisseur « ${c.providerKey} » inactif ou non configuré.` }, ['active']);
      skip.add(c.id);
      continue;
    }
    const outcome = await sendOne(d, c, h, counts);
    processed++;
    if (typeof outcome === 'object') {
      if (outcome.quota === 'campaign_daily') {
        await setCampaign(d, c.id, { status: 'waiting_quota', pauseReason: 'quota', lastError: QUOTA_SCOPE_LABELS.campaign_daily }, ['active']);
        skip.add(c.id);
        continue;
      }
      // Quota global ou fournisseur : toutes les campagnes actives attendent le prochain quota.
      await d.db.update(mailCampaigns).set({ status: 'waiting_quota', pauseReason: 'quota', lastError: QUOTA_SCOPE_LABELS[outcome.quota], updatedAt: d.now() }).where(eq(mailCampaigns.status, 'active'));
      report.stopped = QUOTA_SCOPE_LABELS[outcome.quota];
      break;
    }
    switch (outcome) {
      case 'sent':
        report.sent++;
        break;
      case 'failed':
        report.failed++;
        break;
      case 'cancelled':
        report.cancelled++;
        break;
      case 'postponed':
        report.postponed++;
        break;
      case 'uncertain':
        report.uncertain++;
        break;
      case 'retry':
        report.failed++;
        break;
      case 'empty':
        skip.add(c.id);
        if (await completeIfDone(d, c.id)) report.completed++;
        processed--;
        break;
      case 'paused':
      case 'paced':
        skip.add(c.id);
        processed--;
        break;
      case 'global_paced':
        report.stopped = 'Répartition horaire : la suite des envois est prévue aux créneaux suivants.';
        break loop;
      case 'rate_limited':
        report.stopped = 'Limite de débit du fournisseur : reprise à la prochaine exécution.';
        break loop;
      case 'provider_error':
        skip.add(c.id);
        break;
      case 'provider_quota':
        await d.db.update(mailCampaigns).set({ status: 'waiting_quota', pauseReason: 'quota', lastError: 'Quota atteint chez le fournisseur.', updatedAt: d.now() }).where(and(eq(mailCampaigns.status, 'active'), eq(mailCampaigns.providerKey, c.providerKey)));
        report.stopped = 'Quota atteint chez le fournisseur.';
        break loop;
    }
    if (outcome === 'sent' || outcome === 'failed' || outcome === 'retry' || outcome === 'uncertain') await sleep(Math.ceil(1000 / h.provider.maxRequestsPerSecond));
  }
  return report;
}
