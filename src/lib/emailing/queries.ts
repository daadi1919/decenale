import 'server-only';
/** Lectures de l'administration (aucune écriture ici). */
import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  mailCampaignLists,
  mailCampaigns,
  mailContacts,
  mailCustomFields,
  mailImports,
  mailListMembers,
  mailLists,
  mailMessages,
  mailProviders,
  mailQuotaCounters,
  mailSuppressions,
  mailTemplates,
  mailTemplateVersions,
  users,
} from '@/lib/db/schema';
import type { MailSettings } from './config';
import { contactWhere, parseFilters, type ContactFilters } from './engine/filters';
import { effectiveWindow, estimateEnd, nextDayStart, quotaKeys, zoned } from './schedule';
import { providerInfo } from './providers/registry';

export const PAGE_SIZE = 50;
const pageOf = (v: unknown) => Math.max(1, Math.min(10_000, Number(Array.isArray(v) ? v[0] : v) || 1));

/* ───────────── Contacts ───────────── */

export function contactFiltersFrom(sp: Record<string, string | string[] | undefined>) {
  return { filters: parseFilters(sp), page: pageOf(sp.page) };
}

export async function listContacts(f: ContactFilters, page: number) {
  const where = contactWhere(f);
  const [rows, [{ n }]] = await Promise.all([
    db.select().from(mailContacts).where(where).orderBy(desc(mailContacts.createdAt)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
    db.select({ n: count() }).from(mailContacts).where(where).then((r) => r as [{ n: number }]),
  ]);
  const ids = rows.map((r) => r.id);
  const memberships = ids.length
    ? await db.select({ contactId: mailListMembers.contactId, name: mailLists.name }).from(mailListMembers).innerJoin(mailLists, eq(mailLists.id, mailListMembers.listId)).where(inArray(mailListMembers.contactId, ids))
    : [];
  const listsBy = new Map<string, string[]>();
  for (const m of memberships) listsBy.set(m.contactId, [...(listsBy.get(m.contactId) ?? []), m.name]);
  return { rows: rows.map((c) => ({ c, lists: listsBy.get(c.id) ?? [] })), total: n };
}

export async function getContact(id: string) {
  const [c] = await db.select().from(mailContacts).where(eq(mailContacts.id, id));
  if (!c) return null;
  const [lists, messages, suppression] = await Promise.all([
    db.select({ listId: mailListMembers.listId }).from(mailListMembers).where(eq(mailListMembers.contactId, id)),
    db
      .select({ m: mailMessages, campaign: mailCampaigns.name })
      .from(mailMessages)
      .leftJoin(mailCampaigns, eq(mailCampaigns.id, mailMessages.campaignId))
      .where(or(eq(mailMessages.contactId, id), c.emailNormalized ? eq(mailMessages.toEmailNormalized, c.emailNormalized) : undefined))
      .orderBy(desc(mailMessages.createdAt))
      .limit(100),
    c.emailNormalized ? db.select().from(mailSuppressions).where(eq(mailSuppressions.emailNormalized, c.emailNormalized)) : Promise.resolve([]),
  ]);
  return { c, listIds: lists.map((l) => l.listId), messages, suppression: suppression[0] ?? null };
}

export const listCustomFields = () => db.select().from(mailCustomFields).orderBy(asc(mailCustomFields.position), asc(mailCustomFields.label));

/** Doublons probables (l'adresse e-mail est unique) : même SIRET, ou même raison sociale et code postal. */
export async function duplicateGroups(limit = 50) {
  const bySiret = await db.execute<{ key: string; ids: string[] }>(
    sql`select siret as key, array_agg(id order by created_at) as ids from mail_contacts where siret is not null and siret <> '' group by siret having count(*) > 1 limit ${limit}`,
  );
  const byName = await db.execute<{ key: string; ids: string[] }>(
    sql`select lower(unaccent_name) || ' ' || postal_code as key, ids from (select regexp_replace(lower(company_name), '[^a-z0-9]+', '', 'g') as unaccent_name, postal_code, array_agg(id order by created_at) as ids, count(*) as n from mail_contacts where company_name is not null and postal_code is not null and (siret is null or siret = '') group by 1, 2) t where n > 1 limit ${limit}`,
  );
  const groups = [...bySiret, ...byName].map((g) => ({ key: g.key, ids: g.ids }));
  const all = [...new Set(groups.flatMap((g) => g.ids))];
  const contacts = all.length ? await db.select().from(mailContacts).where(inArray(mailContacts.id, all)) : [];
  const byId = new Map(contacts.map((c) => [c.id, c]));
  return groups.map((g) => ({ key: g.key, contacts: g.ids.map((i) => byId.get(i)!).filter(Boolean) }));
}

/* ───────────── Listes ───────────── */

export async function listLists() {
  const lists = await db.select().from(mailLists).orderBy(asc(mailLists.name));
  const counts = await db.select({ listId: mailListMembers.listId, n: count() }).from(mailListMembers).groupBy(mailListMembers.listId);
  const byId = new Map(counts.map((c) => [c.listId, c.n]));
  const out = [];
  for (const l of lists) {
    let n = byId.get(l.id) ?? 0;
    if (l.kind === 'dynamic') {
      const where = contactWhere(parseFilters(l.criteria));
      n = where ? ((await db.select({ n: count() }).from(mailContacts).where(where))[0]?.n ?? 0) : 0;
    }
    out.push({ l, count: n });
  }
  return out;
}

export async function getList(id: string, page: number) {
  const [l] = await db.select().from(mailLists).where(eq(mailLists.id, id));
  if (!l) return null;
  if (l.kind === 'dynamic') {
    const where = contactWhere(parseFilters(l.criteria));
    if (!where) return { l, rows: [], total: 0 };
    const [rows, [{ n }]] = await Promise.all([
      db.select().from(mailContacts).where(where).orderBy(asc(mailContacts.companyName)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
      db.select({ n: count() }).from(mailContacts).where(where).then((r) => r as [{ n: number }]),
    ]);
    return { l, rows, total: n };
  }
  const [rows, [{ n }]] = await Promise.all([
    db.select({ c: mailContacts }).from(mailListMembers).innerJoin(mailContacts, eq(mailContacts.id, mailListMembers.contactId)).where(eq(mailListMembers.listId, id)).orderBy(asc(mailContacts.companyName)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
    db.select({ n: count() }).from(mailListMembers).where(eq(mailListMembers.listId, id)).then((r) => r as [{ n: number }]),
  ]);
  return { l, rows: rows.map((r) => r.c), total: n };
}

export const listListsLite = () => db.select({ id: mailLists.id, name: mailLists.name, kind: mailLists.kind }).from(mailLists).orderBy(asc(mailLists.name));

/* ───────────── Imports ───────────── */

export const listImports = () =>
  db
    .select({ i: { id: mailImports.id, filename: mailImports.filename, format: mailImports.format, status: mailImports.status, report: mailImports.report, createdAt: mailImports.createdAt, completedAt: mailImports.completedAt }, user: users.name })
    .from(mailImports)
    .leftJoin(users, eq(users.id, mailImports.createdById))
    .orderBy(desc(mailImports.createdAt))
    .limit(200);

export async function getImport(id: string) {
  const [i] = await db.select().from(mailImports).where(eq(mailImports.id, id));
  return i ?? null;
}

/* ───────────── Modèles ───────────── */

export const listTemplates = () => db.select().from(mailTemplates).orderBy(desc(mailTemplates.updatedAt));
export const listTemplatesLite = () => db.select({ id: mailTemplates.id, name: mailTemplates.name, status: mailTemplates.status, currentVersion: mailTemplates.currentVersion }).from(mailTemplates).orderBy(asc(mailTemplates.name));

export async function getTemplate(id: string) {
  const [t] = await db.select().from(mailTemplates).where(eq(mailTemplates.id, id));
  if (!t) return null;
  const versions = await db
    .select({ id: mailTemplateVersions.id, version: mailTemplateVersions.version, subject: mailTemplateVersions.subject, createdAt: mailTemplateVersions.createdAt, author: users.name })
    .from(mailTemplateVersions)
    .leftJoin(users, eq(users.id, mailTemplateVersions.createdById))
    .where(eq(mailTemplateVersions.templateId, id))
    .orderBy(desc(mailTemplateVersions.version));
  const usedBy = versions.length
    ? await db.select({ id: mailCampaigns.id, name: mailCampaigns.name, status: mailCampaigns.status, versionId: mailCampaigns.templateVersionId }).from(mailCampaigns).where(inArray(mailCampaigns.templateVersionId, versions.map((v) => v.id)))
    : [];
  return { t, versions, usedBy };
}

/* ───────────── Campagnes ───────────── */

export async function campaignCounts(ids: string[]) {
  if (!ids.length) return new Map<string, Record<string, number>>();
  const rows = await db.select({ id: mailMessages.campaignId, status: mailMessages.status, n: count() }).from(mailMessages).where(inArray(mailMessages.campaignId, ids)).groupBy(mailMessages.campaignId, mailMessages.status);
  const map = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const m = map.get(r.id!) ?? {};
    m[r.status] = r.n;
    map.set(r.id!, m);
  }
  return map;
}

export function summarize(counts: Record<string, number> = {}) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const pending = (counts.pending ?? 0) + (counts.processing ?? 0);
  const accepted = (counts.accepted ?? 0) + (counts.delivered ?? 0) + (counts.delayed ?? 0) + (counts.bounced ?? 0) + (counts.complained ?? 0);
  return {
    total,
    pending,
    processed: total - pending,
    accepted,
    delivered: counts.delivered ?? 0,
    bounced: counts.bounced ?? 0,
    complained: counts.complained ?? 0,
    failed: counts.failed ?? 0,
    uncertain: counts.uncertain ?? 0,
    cancelled: (counts.cancelled ?? 0) + (counts.unsubscribed ?? 0),
  };
}

export async function listCampaigns(showArchived: boolean) {
  const rows = await db
    .select({ c: mailCampaigns, template: mailTemplates.name })
    .from(mailCampaigns)
    .leftJoin(mailTemplates, eq(mailTemplates.id, mailCampaigns.templateId))
    .where(showArchived ? undefined : isNull(mailCampaigns.archivedAt))
    .orderBy(desc(mailCampaigns.createdAt));
  const counts = await campaignCounts(rows.map((r) => r.c.id));
  return rows.map((r) => ({ ...r, stats: summarize(counts.get(r.c.id)) }));
}

export async function getCampaign(id: string) {
  const [c] = await db.select().from(mailCampaigns).where(eq(mailCampaigns.id, id));
  if (!c) return null;
  const [lists, version, template, counts, errors] = await Promise.all([
    db.select({ id: mailLists.id, name: mailLists.name, kind: mailLists.kind }).from(mailCampaignLists).innerJoin(mailLists, eq(mailLists.id, mailCampaignLists.listId)).where(eq(mailCampaignLists.campaignId, id)),
    c.templateVersionId ? db.select().from(mailTemplateVersions).where(eq(mailTemplateVersions.id, c.templateVersionId)).then((r) => r[0] ?? null) : Promise.resolve(null),
    c.templateId ? db.select().from(mailTemplates).where(eq(mailTemplates.id, c.templateId)).then((r) => r[0] ?? null) : Promise.resolve(null),
    campaignCounts([id]),
    db.select({ error: mailMessages.lastError, n: count() }).from(mailMessages).where(and(eq(mailMessages.campaignId, id), inArray(mailMessages.status, ['failed', 'uncertain', 'bounced']), isNotNull(mailMessages.lastError))).groupBy(mailMessages.lastError).orderBy(desc(count())).limit(10),
  ]);
  return { c, lists, version, template, stats: summarize(counts.get(id)), raw: counts.get(id) ?? {}, errors };
}

/* ───────────── Historique ───────────── */

export function messageFiltersFrom(sp: Record<string, string | string[] | undefined>) {
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v)?.trim().slice(0, 200) || undefined;
  };
  return { q: one('q'), status: one('status'), campaign: one('campagne'), kind: one('type'), page: pageOf(sp.page) };
}

export async function listMessages(f: ReturnType<typeof messageFiltersFrom>) {
  const conds: (SQL | undefined)[] = [];
  if (f.q) conds.push(ilike(mailMessages.toEmailNormalized, `%${f.q.toLowerCase().replace(/[%_\\]/g, (m) => `\\${m}`)}%`));
  if (f.status) conds.push(eq(mailMessages.status, f.status as never));
  if (f.campaign && /^[0-9a-f-]{36}$/.test(f.campaign)) conds.push(eq(mailMessages.campaignId, f.campaign));
  if (f.kind) conds.push(eq(mailMessages.kind, f.kind));
  const where = conds.filter(Boolean).length ? and(...(conds.filter(Boolean) as SQL[])) : undefined;
  const [rows, [{ n }]] = await Promise.all([
    db
      .select({ m: { id: mailMessages.id, kind: mailMessages.kind, toEmail: mailMessages.toEmail, subject: mailMessages.subject, status: mailMessages.status, providerKey: mailMessages.providerKey, providerMessageId: mailMessages.providerMessageId, attempts: mailMessages.attempts, lastError: mailMessages.lastError, scheduledFor: mailMessages.scheduledFor, sentAt: mailMessages.sentAt, deliveredAt: mailMessages.deliveredAt, processedAt: mailMessages.processedAt, createdAt: mailMessages.createdAt, contactId: mailMessages.contactId }, campaign: mailCampaigns.name, campaignId: mailCampaigns.id })
      .from(mailMessages)
      .leftJoin(mailCampaigns, eq(mailCampaigns.id, mailMessages.campaignId))
      .where(where)
      .orderBy(desc(mailMessages.updatedAt))
      .limit(PAGE_SIZE)
      .offset((f.page - 1) * PAGE_SIZE),
    db.select({ n: count() }).from(mailMessages).where(where).then((r) => r as [{ n: number }]),
  ]);
  return { rows, total: n };
}

export const listCampaignsLite = () => db.select({ id: mailCampaigns.id, name: mailCampaigns.name }).from(mailCampaigns).orderBy(desc(mailCampaigns.createdAt));

/** Historique des communications d'une entreprise de veille ou d'une demande (fiches existantes). */
export async function communicationsFor(link: { veilleCompanyId?: string; leadId?: string }) {
  const contacts = await db
    .select({ id: mailContacts.id, email: mailContacts.emailNormalized })
    .from(mailContacts)
    .where(link.veilleCompanyId ? eq(mailContacts.veilleCompanyId, link.veilleCompanyId) : eq(mailContacts.leadId, link.leadId!));
  if (!contacts.length) return { contacts, messages: [] };
  const messages = await db
    .select({ id: mailMessages.id, toEmail: mailMessages.toEmail, subject: mailMessages.subject, status: mailMessages.status, sentAt: mailMessages.sentAt, createdAt: mailMessages.createdAt, campaign: mailCampaigns.name, kind: mailMessages.kind })
    .from(mailMessages)
    .leftJoin(mailCampaigns, eq(mailCampaigns.id, mailMessages.campaignId))
    .where(inArray(mailMessages.contactId, contacts.map((c) => c.id)))
    .orderBy(desc(mailMessages.createdAt))
    .limit(50);
  return { contacts, messages };
}

/* ───────────── Exclusions ───────────── */

export async function listSuppressions(q: string | undefined, page: number) {
  const where = q ? ilike(mailSuppressions.emailNormalized, `%${q.toLowerCase().replace(/[%_\\]/g, (m) => `\\${m}`)}%`) : undefined;
  const [rows, [{ n }]] = await Promise.all([
    db.select({ s: mailSuppressions, user: users.name }).from(mailSuppressions).leftJoin(users, eq(users.id, mailSuppressions.createdById)).where(where).orderBy(desc(mailSuppressions.createdAt)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
    db.select({ n: count() }).from(mailSuppressions).where(where).then((r) => r as [{ n: number }]),
  ]);
  return { rows, total: n };
}

/* ───────────── Configuration ───────────── */

export const listProviders = () =>
  db
    .select({
      key: mailProviders.key,
      active: mailProviders.active,
      hasKey: sql<boolean>`${mailProviders.apiKeyEncrypted} is not null`,
      apiKeyHint: mailProviders.apiKeyHint,
      hasWebhookSecret: sql<boolean>`${mailProviders.webhookSecretEncrypted} is not null`,
      domain: mailProviders.domain,
      fromName: mailProviders.fromName,
      fromEmail: mailProviders.fromEmail,
      replyTo: mailProviders.replyTo,
      planDailyCap: mailProviders.planDailyCap,
      planMonthlyCap: mailProviders.planMonthlyCap,
      lastTestAt: mailProviders.lastTestAt,
      lastTestOk: mailProviders.lastTestOk,
      lastTestMessage: mailProviders.lastTestMessage,
    })
    .from(mailProviders);

/* ───────────── Tableau de bord ───────────── */

export async function dashboard(s: MailSettings) {
  const now = new Date();
  const tz = s.sending.timezone;
  const provider = s.activeProvider;
  const keys = quotaKeys(now, tz, provider, providerInfo(provider)?.quotaTimeZone ?? 'UTC');
  const [prov] = await db.select({ planDailyCap: mailProviders.planDailyCap, planMonthlyCap: mailProviders.planMonthlyCap, active: mailProviders.active }).from(mailProviders).where(eq(mailProviders.key, provider));
  const counters = await db.select().from(mailQuotaCounters).where(inArray(mailQuotaCounters.key, [keys.business, keys.providerDay, keys.providerMonth]));
  const get = (k: string) => counters.find((c) => c.key === k);
  const z = zoned(now, tz);
  // Début du jour et du mois dans le fuseau métier (à l'heure près lors d'un changement d'heure).
  const dayStart = new Date(now.getTime() - z.minutes * 60_000 - now.getUTCSeconds() * 1000);
  const monthStart = new Date(dayStart.getTime() - (Number(z.day.slice(8)) - 1) * 86400_000);
  const [byStatusMonth, byStatusToday, campaigns, contactsTotal, contactsSendable, suppressions, uncertain, failedRecent, errors, imports] = await Promise.all([
    db.select({ status: mailMessages.status, n: count() }).from(mailMessages).where(gte(mailMessages.sentAt, monthStart)).groupBy(mailMessages.status),
    db.select({ status: mailMessages.status, n: count() }).from(mailMessages).where(gte(mailMessages.sentAt, dayStart)).groupBy(mailMessages.status),
    db.select().from(mailCampaigns).where(and(isNull(mailCampaigns.archivedAt), inArray(mailCampaigns.status, ['active', 'scheduled', 'paused', 'waiting_quota', 'error']))).orderBy(desc(mailCampaigns.priority)),
    db.select({ n: count() }).from(mailContacts),
    db.select({ n: count() }).from(mailContacts).where(and(eq(mailContacts.status, 'active'), eq(mailContacts.consentStatus, 'opt_in'), isNotNull(mailContacts.emailNormalized))),
    db.select({ n: count() }).from(mailSuppressions),
    db.select({ n: count() }).from(mailMessages).where(eq(mailMessages.status, 'uncertain')),
    db.select({ n: count() }).from(mailMessages).where(and(eq(mailMessages.status, 'failed'), gte(mailMessages.updatedAt, new Date(now.getTime() - 7 * 86400_000)))),
    db.select({ error: mailMessages.lastError, n: count() }).from(mailMessages).where(and(inArray(mailMessages.status, ['failed', 'uncertain']), gte(mailMessages.updatedAt, new Date(now.getTime() - 7 * 86400_000)))).groupBy(mailMessages.lastError).orderBy(desc(count())).limit(5),
    db.select({ n: count() }).from(mailImports).where(eq(mailImports.status, 'done')),
  ]);
  const counts = await campaignCounts(campaigns.map((c) => c.id));
  const sum = (rows: { status: string; n: number }[], st: string[]) => rows.filter((r) => st.includes(r.status)).reduce((a, r) => a + r.n, 0);
  const sentStatuses = ['accepted', 'delivered', 'delayed', 'bounced', 'complained'];
  const bizToday = get(keys.business)?.count ?? 0;
  const month = get(keys.providerMonth);
  const monthUsed = Math.max(month?.count ?? 0, month?.observed ?? 0);
  const perDay = Math.max(1, Math.min(s.sending.dailyLimit, prov?.planDailyCap ? prov.planDailyCap - s.sending.reservedForOtherSends : Infinity));
  const dailyExhausted = bizToday >= s.sending.dailyLimit || Boolean(get(keys.providerDay)?.exhausted);
  const monthCap = [s.sending.monthlyLimit, prov?.planMonthlyCap ?? 0].filter((x) => x > 0);
  const progress = campaigns.map((c) => {
    const st = summarize(counts.get(c.id));
    const window = effectiveWindow(c, { days: s.sending.days, start: s.sending.start, end: s.sending.end });
    const est = st.pending ? estimateEnd({ remaining: st.pending, perDay: Math.min(perDay, c.dailyLimit || Infinity), start: dailyExhausted ? nextDayStart(now, tz) : now, tz, window, endAt: c.endAt }) : null;
    return { c, st, estimatedEnd: est?.date ?? null, nextResume: c.status === 'waiting_quota' ? nextDayStart(now, tz) : null };
  });
  return {
    keys,
    today: { business: bizToday, limit: s.sending.dailyLimit, providerUsed: Math.max(get(keys.providerDay)?.count ?? 0, get(keys.providerDay)?.observed ?? 0), providerCap: prov?.planDailyCap ?? 0, accepted: sum(byStatusToday, sentStatuses) },
    month: { used: monthUsed, cap: monthCap.length ? Math.min(...monthCap) : 0, accepted: sum(byStatusMonth, sentStatuses), delivered: sum(byStatusMonth, ['delivered']), bounced: sum(byStatusMonth, ['bounced']), complained: sum(byStatusMonth, ['complained']) },
    providerActive: prov?.active ?? false,
    campaigns: progress,
    contacts: { total: contactsTotal[0]?.n ?? 0, sendable: contactsSendable[0]?.n ?? 0, suppressed: suppressions[0]?.n ?? 0 },
    todo: { uncertain: uncertain[0]?.n ?? 0, failedRecent: failedRecent[0]?.n ?? 0, campaignsInError: campaigns.filter((c) => c.status === 'error').length, errors },
    importsDone: imports[0]?.n ?? 0,
    pendingTotal: progress.reduce((a, p) => a + p.st.pending, 0),
  };
}
