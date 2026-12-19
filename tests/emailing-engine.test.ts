/**
 * Tests d'intégration du moteur d'emailing sur une base PostgreSQL de TEST, avec un fournisseur
 * simulé (aucun e-mail réel). Exécutés seulement si EMAILING_TEST_DATABASE_URL est défini et
 * désigne une base dont le nom se termine par « _test » (protection contre toute base réelle).
 *   EMAILING_TEST_DATABASE_URL=postgres://…/decenale_emailing_test npm test
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { and, eq, sql } from 'drizzle-orm';
import * as schema from '../src/lib/db/schema.ts';
import { parseMailSettings } from '../src/lib/emailing/config.ts';
import { runEmailingTick, type EngineDeps, type ProviderHandle } from '../src/lib/emailing/engine/tick.ts';
import { activateCampaign, campaignRecap } from '../src/lib/emailing/engine/campaign.ts';
import { processWebhookEvent } from '../src/lib/emailing/engine/webhooks.ts';
import { applyUnsubscribe } from '../src/lib/emailing/engine/unsubscribe.ts';
import { executeImport, checkImport } from '../src/lib/emailing/engine/imports.ts';
import { suppressEmail } from '../src/lib/emailing/engine/suppress.ts';
import type { EmailProvider, OutgoingEmail, SendResult } from '../src/lib/emailing/providers/types.ts';

const URL_ = process.env.EMAILING_TEST_DATABASE_URL ?? '';
const dbName = (() => {
  try {
    return new URL(URL_).pathname.replace(/^\//, '');
  } catch {
    return '';
  }
})();
const skip = !URL_ || !dbName.endsWith('_test') ? 'EMAILING_TEST_DATABASE_URL absent ou base non « _test »' : false;

const client = skip ? null : postgres(URL_, { prepare: false, max: 10, onnotice: () => {} });
const db = client ? drizzle(client, { schema }) : (null as never);
const { mailCampaigns, mailCampaignLists, mailContacts, mailListMembers, mailLists, mailMessages, mailSuppressions, mailTemplates, mailTemplateVersions, mailQuotaCounters } = schema;

before(async () => {
  if (skip) return;
  await db.execute(sql`select 1`);
});
after(async () => {
  await client?.end();
});
beforeEach(async () => {
  if (skip) return;
  await db.execute(
    sql`truncate mail_events, mail_messages, mail_campaign_lists, mail_campaigns, mail_template_versions, mail_templates, mail_list_members, mail_lists, mail_imports, mail_suppressions, mail_quota_counters, mail_contacts, mail_custom_fields, mail_audit restart identity cascade`,
  );
});

/* ───────────── Fournisseur simulé ───────────── */

function mockProvider(behavior?: (email: OutgoingEmail, key: string, call: number) => SendResult | Promise<SendResult>, opts: { requiresExplicitOptIn?: boolean; delayMs?: number } = {}) {
  const calls: { key: string; to: string }[] = [];
  const accepted = new Map<string, string>();
  const provider: EmailProvider = {
    key: 'mock',
    label: 'Fournisseur simulé',
    requiresExplicitOptIn: opts.requiresExplicitOptIn ?? true,
    quotaTimeZone: 'UTC',
    real: false,
    maxRequestsPerSecond: 1000,
    async send(email, key) {
      calls.push({ key, to: email.to });
      if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
      // Comme Resend : une clé déjà acceptée renvoie la réponse d'origine sans renvoyer l'e-mail.
      if (accepted.has(key)) return { kind: 'accepted', providerMessageId: accepted.get(key)! };
      const r = behavior ? await behavior(email, key, calls.length) : ({ kind: 'accepted', providerMessageId: `id-${key}` } as SendResult);
      if (r.kind === 'accepted') accepted.set(key, r.providerMessageId);
      return r;
    },
    async testConnection() {
      return { ok: true, message: 'ok' };
    },
    verifyWebhook: () => true,
    parseWebhook: () => null,
  };
  return { provider, calls, accepted };
}

const MONDAY_10H = new Date('2026-12-21T09:00:00Z'); // lundi 10h00 à Paris
const day = (n: number, base = MONDAY_10H) => new Date(base.getTime() + n * 86400000);

function settings(over: Record<string, unknown> = {}) {
  return parseMailSettings({
    enabled: true,
    sending: { dailyLimit: 100, monthlyLimit: 3000, days: [1, 2, 3, 4, 5, 6, 7], start: '08:00', end: '20:00', spread: false, minDaysBetween: 0, maxAttempts: 3, retryMinutes: 30, ...((over.sending as object) ?? {}) },
    general: { companyName: 'MisterDécennale', legalAddress: '1 rue de Test, 75001 Paris' },
    ...Object.fromEntries(Object.entries(over).filter(([k]) => k !== 'sending')),
  });
}

function deps(provider: EmailProvider, now: () => Date, over: Partial<EngineDeps> & { handle?: Partial<ProviderHandle>; settings?: ReturnType<typeof settings> } = {}): EngineDeps {
  const handle: ProviderHandle = { provider, active: true, planDailyCap: 100, planMonthlyCap: 3000, ...over.handle };
  return {
    db,
    settings: over.settings ?? settings(),
    workerId: `test:${Math.random().toString(36).slice(2, 8)}`,
    deadline: Date.now() + 120_000,
    now,
    getProvider: async () => handle,
    unsubscribeUrl: (id) => `https://test.invalid/desinscription/${id}`,
    oneClickUrl: (id) => `https://test.invalid/api/emailing/desinscription/${id}`,
    quoteUrl: 'https://test.invalid/devis',
    sleep: async () => {},
    maxPerTick: over.maxPerTick ?? 1000,
  };
}

async function seedContacts(n: number, prefix = 'c', consent: 'opt_in' | 'legitimate_interest' | 'unknown' = 'opt_in') {
  const rows = Array.from({ length: n }, (_, i) => ({
    email: `${prefix}${i}@exemple.test`,
    emailNormalized: `${prefix}${i}@exemple.test`,
    firstName: `Prénom${i}`,
    lastName: `Nom${i}`,
    companyName: `Entreprise ${i}`,
    city: 'Cergy',
    consentStatus: consent,
    consentProof: consent === 'opt_in' ? 'Formulaire de contact du 01/12/2026' : null,
  }));
  const out: { id: string }[] = [];
  for (let i = 0; i < rows.length; i += 500) out.push(...(await db.insert(mailContacts).values(rows.slice(i, i + 500)).returning({ id: mailContacts.id })));
  return out.map((r) => r.id);
}

async function campaignWith(contactIds: string[], over: Partial<typeof mailCampaigns.$inferInsert> = {}, html = '<p>Bonjour {{prenom}} de {{raison_sociale}}</p>') {
  const [tpl] = await db.insert(mailTemplates).values({ name: 'Modèle', subject: 'Offre {{raison_sociale}}', html, text: '', status: 'active', currentVersion: 1 }).returning();
  await db.insert(mailTemplateVersions).values({ templateId: tpl!.id, version: 1, subject: tpl!.subject, html, text: '' });
  const [list] = await db.insert(mailLists).values({ name: `Liste ${Math.random()}` }).returning();
  for (let i = 0; i < contactIds.length; i += 500) await db.insert(mailListMembers).values(contactIds.slice(i, i + 500).map((contactId) => ({ listId: list!.id, contactId })));
  const [c] = await db
    .insert(mailCampaigns)
    .values({ name: `Campagne ${Math.random()}`, templateId: tpl!.id, providerKey: 'mock', fromName: 'MisterDécennale', fromEmail: 'contact@exemple.test', replyTo: '', ...over })
    .returning();
  await db.insert(mailCampaignLists).values({ campaignId: c!.id, listId: list!.id });
  return c!;
}

async function activate(c: typeof mailCampaigns.$inferSelect, provider: EmailProvider, now = MONDAY_10H, s = settings()) {
  const r = await activateCampaign(db, c, { settings: s, handle: { provider, active: true, planDailyCap: 100, planMonthlyCap: 3000 }, userId: null, now });
  assert.ok(r.ok, JSON.stringify(r));
  return r;
}

const countBy = async (campaignId: string, status: string) =>
  (await db.select({ n: sql<number>`count(*)::int` }).from(mailMessages).where(and(eq(mailMessages.campaignId, campaignId), eq(mailMessages.status, status as never))))[0]!.n;
const statusOf = async (id: string) => (await db.select({ s: mailCampaigns.status }).from(mailCampaigns).where(eq(mailCampaigns.id, id)))[0]!.s;

/* ───────────── Scénarios ───────────── */

test('campagne de 250 contacts : 100 par jour au plus, reprise automatique, fin au 3e jour', { skip }, async () => {
  const { provider, calls } = mockProvider();
  const c = await campaignWith(await seedContacts(250));
  const r = await activate(c, provider);
  assert.equal(r.ok && r.queued, 250);
  assert.equal(calls.length, 0, 'l’activation n’envoie rien');
  let now = MONDAY_10H;
  const d = deps(provider, () => now);
  await runEmailingTick(d);
  assert.equal(calls.length, 100);
  assert.equal(await statusOf(c.id), 'waiting_quota');
  await runEmailingTick(d);
  assert.equal(calls.length, 100, 'plafond quotidien respecté');
  now = day(1);
  await runEmailingTick(d);
  assert.equal(calls.length, 200);
  now = day(2);
  await runEmailingTick(d);
  assert.equal(calls.length, 250);
  assert.equal(await statusOf(c.id), 'completed');
  assert.equal(new Set(calls.map((x) => x.key)).size, 250, 'aucun double envoi');
  assert.equal(await countBy(c.id, 'accepted'), 250);
});

test('plusieurs campagnes actives : total global ≤ 100, limite propre respectée, priorité appliquée', { skip }, async () => {
  const { provider, calls } = mockProvider();
  const a = await campaignWith(await seedContacts(150, 'a'), { dailyLimit: 60 });
  const b = await campaignWith(await seedContacts(150, 'b'));
  await activate(a, provider);
  await activate(b, provider);
  await runEmailingTick(deps(provider, () => MONDAY_10H));
  assert.equal(calls.length, 100);
  const sentA = await countBy(a.id, 'accepted');
  const sentB = await countBy(b.id, 'accepted');
  assert.equal(sentA + sentB, 100);
  assert.ok(sentA <= 60 && sentA > 0 && sentB >= 40, `A=${sentA} B=${sentB}`);
  // Priorité : une campagne prioritaire passe avant les autres.
  const { provider: p2, calls: c2 } = mockProvider();
  const hi = await campaignWith(await seedContacts(30, 'h'), { priority: 10 });
  await activate(hi, p2, day(1));
  await runEmailingTick(deps(p2, () => day(1), { maxPerTick: 30 }));
  assert.equal(c2.length, 30);
  assert.ok(c2.every((x) => x.to.startsWith('h')), 'la campagne prioritaire est servie en premier');
});

test('exécutions concurrentes du moteur : jamais plus de 100, jamais deux fois le même message', { skip }, async () => {
  const { provider, calls } = mockProvider(undefined, { delayMs: 2 });
  const c = await campaignWith(await seedContacts(250));
  await activate(c, provider);
  await Promise.all(Array.from({ length: 6 }, () => runEmailingTick(deps(provider, () => MONDAY_10H))));
  assert.equal(calls.length, 100);
  assert.equal(new Set(calls.map((x) => x.key)).size, 100);
  const [biz] = await db.select().from(mailQuotaCounters).where(eq(mailQuotaCounters.key, 'biz:day:2026-12-21'));
  assert.equal(biz!.count, 100);
});

test('mise en pause : aucun nouvel envoi ; reprise : les envois continuent', { skip }, async () => {
  const { provider, calls } = mockProvider();
  const c = await campaignWith(await seedContacts(20));
  await activate(c, provider);
  await db.update(mailCampaigns).set({ status: 'paused', pauseReason: 'manual' }).where(eq(mailCampaigns.id, c.id));
  await runEmailingTick(deps(provider, () => MONDAY_10H));
  assert.equal(calls.length, 0);
  await db.update(mailCampaigns).set({ status: 'active', pauseReason: null }).where(eq(mailCampaigns.id, c.id));
  await runEmailingTick(deps(provider, () => MONDAY_10H));
  assert.equal(calls.length, 20);
  assert.equal(await statusOf(c.id), 'completed');
});

test('redémarrage : un traitement interrompu reprend avec la même clé, sans double envoi', { skip }, async () => {
  const { provider, calls, accepted } = mockProvider();
  const c = await campaignWith(await seedContacts(3));
  await activate(c, provider);
  const [m] = await db.select().from(mailMessages).where(eq(mailMessages.campaignId, c.id)).limit(1);
  // Le fournisseur avait accepté le message, mais l'exécution s'est arrêtée avant l'enregistrement.
  accepted.set(m!.idempotencyKey, 'id-deja-accepte');
  await db
    .update(mailMessages)
    .set({ status: 'processing', attempts: 1, firstAttemptAt: new Date(MONDAY_10H.getTime() - 20 * 60_000), lockedAt: new Date(MONDAY_10H.getTime() - 20 * 60_000), lockedBy: 'ancien' })
    .where(eq(mailMessages.id, m!.id));
  const r = await runEmailingTick(deps(provider, () => MONDAY_10H));
  assert.equal(r.recovered, 1);
  const [after] = await db.select().from(mailMessages).where(eq(mailMessages.id, m!.id));
  assert.equal(after!.status, 'accepted');
  assert.equal(after!.providerMessageId, 'id-deja-accepte');
  assert.equal(calls.filter((x) => x.key === m!.idempotencyKey).length, 1);
});

test('échec temporaire du fournisseur : nouvelle tentative limitée, même clé et même contenu', { skip }, async () => {
  const seen = new Map<string, number>();
  const bodies = new Map<string, string>();
  const { provider, calls } = mockProvider((email, key) => {
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (bodies.has(key)) assert.equal(bodies.get(key), email.html, 'contenu identique à chaque tentative');
    bodies.set(key, email.html);
    return n === 1 ? { kind: 'temporary', message: 'HTTP 503', ambiguous: true } : { kind: 'accepted', providerMessageId: `ok-${key}` };
  });
  const c = await campaignWith(await seedContacts(2));
  await activate(c, provider);
  let now = MONDAY_10H;
  await runEmailingTick(deps(provider, () => now));
  assert.equal(await countBy(c.id, 'pending'), 2);
  now = new Date(MONDAY_10H.getTime() + 31 * 60_000);
  await runEmailingTick(deps(provider, () => now));
  assert.equal(await countBy(c.id, 'accepted'), 2);
  assert.equal(calls.length, 4);
  // Tentatives épuisées avec acceptation incertaine : message « à vérifier », jamais renvoyé.
  const { provider: p2, calls: c2 } = mockProvider(() => ({ kind: 'temporary', message: 'délai dépassé', ambiguous: true }));
  const c3 = await campaignWith(await seedContacts(1, 'u'));
  await activate(c3, p2);
  const s = settings({ sending: { maxAttempts: 2, retryMinutes: 1 } });
  for (let i = 0; i < 5; i++) await runEmailingTick(deps(p2, () => new Date(MONDAY_10H.getTime() + i * 10 * 60_000), { settings: s }));
  assert.equal(c2.length, 2);
  assert.equal(await countBy(c3.id, 'uncertain'), 1);
});

test('quota mensuel atteint : arrêt, attente du prochain quota, aucune tentative perdue', { skip }, async () => {
  const { provider, calls } = mockProvider(() => ({ kind: 'quota_exceeded', scope: 'monthly', message: 'monthly_quota_exceeded' }));
  const c = await campaignWith(await seedContacts(5));
  await activate(c, provider);
  await runEmailingTick(deps(provider, () => MONDAY_10H));
  assert.equal(calls.length, 1);
  assert.equal(await statusOf(c.id), 'waiting_quota');
  const [m] = await db.select().from(mailMessages).where(and(eq(mailMessages.campaignId, c.id), eq(mailMessages.attempts, 0)));
  assert.ok(m, 'la tentative refusée pour quota n’est pas comptée');
  await runEmailingTick(deps(provider, () => day(1)));
  assert.equal(calls.length, 1, 'mois épuisé : pas de nouvel essai le lendemain');
  // Plafond mensuel atteint d'après nos compteurs : aucun appel.
  const { provider: p2, calls: c2 } = mockProvider();
  await db.insert(mailQuotaCounters).values({ key: 'prov:mock:month:2027-01', count: 3000 });
  const c4 = await campaignWith(await seedContacts(3, 'm'));
  await activate(c4, p2, new Date('2027-01-04T09:00:00Z'));
  await runEmailingTick(deps(p2, () => new Date('2027-01-04T09:00:00Z')));
  assert.equal(c2.length, 0);
});

test('webhook reçu en double : traité une seule fois ; plainte : adresse exclue', { skip }, async () => {
  const { provider } = mockProvider();
  const ids = await seedContacts(3);
  const c = await campaignWith(ids);
  await activate(c, provider);
  await runEmailingTick(deps(provider, () => MONDAY_10H, { maxPerTick: 1 }));
  const [sent] = await db.select().from(mailMessages).where(eq(mailMessages.status, 'accepted'));
  const ev = { eventId: 'evt_1', type: 'delivered' as const, rawType: 'email.delivered', providerMessageId: sent!.providerMessageId, occurredAt: MONDAY_10H, permanent: false, detail: '' };
  assert.equal(await processWebhookEvent(db, 'mock', ev, { trackEngagement: false }), 'processed');
  assert.equal(await processWebhookEvent(db, 'mock', ev, { trackEngagement: false }), 'duplicate');
  const late = { ...ev, eventId: 'evt_0', type: 'sent' as const, rawType: 'email.sent' };
  await processWebhookEvent(db, 'mock', late, { trackEngagement: false });
  assert.equal((await db.select().from(mailMessages).where(eq(mailMessages.id, sent!.id)))[0]!.status, 'delivered');
  assert.equal(await processWebhookEvent(db, 'mock', { ...ev, eventId: 'evt_open', type: 'opened', rawType: 'email.opened' }, { trackEngagement: false }), 'ignored');
  await processWebhookEvent(db, 'mock', { ...ev, eventId: 'evt_2', type: 'complained', rawType: 'email.complained', permanent: true }, { trackEngagement: false });
  const [sup] = await db.select().from(mailSuppressions).where(eq(mailSuppressions.emailNormalized, sent!.toEmailNormalized));
  assert.equal(sup!.reason, 'complained');
  const [contact] = await db.select().from(mailContacts).where(eq(mailContacts.id, sent!.contactId!));
  assert.equal(contact!.status, 'complained');
});

test('désinscription pendant une campagne active : envois en attente annulés, plus rien envoyé', { skip }, async () => {
  const { provider, calls } = mockProvider();
  const c = await campaignWith(await seedContacts(5));
  await activate(c, provider);
  const [m] = await db.select().from(mailMessages).where(eq(mailMessages.campaignId, c.id)).limit(1);
  const r = await applyUnsubscribe(db, m!.id);
  assert.ok(r.ok);
  await runEmailingTick(deps(provider, () => MONDAY_10H));
  assert.equal(calls.length, 4);
  assert.ok(!calls.some((x) => x.to === m!.toEmail));
  const [after] = await db.select().from(mailMessages).where(eq(mailMessages.id, m!.id));
  assert.equal(after!.status, 'unsubscribed');
  const [contact] = await db.select().from(mailContacts).where(eq(mailContacts.id, m!.contactId!));
  assert.equal(contact!.status, 'unsubscribed');
  assert.equal(contact!.consentStatus, 'refused');
  assert.ok(contact!.unsubscribedAt);
});

test('destinataires non autorisés bloqués (Resend : pas de prospection à froid)', { skip }, async () => {
  const { provider, calls } = mockProvider();
  const ok = await seedContacts(3, 'ok');
  const cold = await seedContacts(4, 'froid', 'legitimate_interest');
  const unknown = await seedContacts(2, 'inconnu', 'unknown');
  const c = await campaignWith([...ok, ...cold, ...unknown]);
  const recap = await campaignRecap(db, c, settings(), { provider, active: true, planDailyCap: 100, planMonthlyCap: 3000 }, MONDAY_10H);
  assert.equal(recap.audience.total, 9);
  assert.equal(recap.audience.authorized.length, 3);
  assert.equal(recap.excludedTotal, 6);
  await activate(c, provider);
  // Retrait du consentement après l'activation : vérifié juste avant l'envoi.
  await db.update(mailContacts).set({ consentStatus: 'unknown' }).where(eq(mailContacts.id, ok[0]!));
  await runEmailingTick(deps(provider, () => MONDAY_10H));
  assert.equal(calls.length, 2);
  assert.ok(calls.every((x) => x.to.startsWith('ok')));
});

test('variable non résolue : l’e-mail n’est pas envoyé', { skip }, async () => {
  const { provider, calls } = mockProvider();
  const ids = await seedContacts(2);
  await db.update(mailContacts).set({ city: null }).where(eq(mailContacts.id, ids[0]!));
  const c = await campaignWith(ids, {}, '<p>Bonjour {{prenom}}, artisan à {{ville}}</p>');
  await activate(c, provider);
  await runEmailingTick(deps(provider, () => MONDAY_10H));
  assert.equal(calls.length, 1);
  const [failed] = await db.select().from(mailMessages).where(and(eq(mailMessages.campaignId, c.id), eq(mailMessages.status, 'failed')));
  assert.match(failed!.lastError ?? '', /ville/);
});

test('répartition progressive : à 10h, une partie seulement du quota est envoyée', { skip }, async () => {
  const { provider, calls } = mockProvider();
  const c = await campaignWith(await seedContacts(100));
  const s = settings({ sending: { spread: true, start: '09:00', end: '18:00' } });
  await activate(c, provider, MONDAY_10H, s);
  await runEmailingTick(deps(provider, () => MONDAY_10H, { settings: s }));
  assert.ok(calls.length > 5 && calls.length < 30, `${calls.length}`);
  assert.equal(await statusOf(c.id), 'active');
});

test('module désactivé : aucun envoi', { skip }, async () => {
  const { provider, calls } = mockProvider();
  const c = await campaignWith(await seedContacts(3));
  await activate(c, provider);
  const r = await runEmailingTick(deps(provider, () => MONDAY_10H, { settings: settings({ enabled: false }) }));
  assert.equal(calls.length, 0);
  assert.ok(r.stopped);
});

test('import : doublons, contacts désinscrits jamais réactivés, rapport détaillé', { skip }, async () => {
  const [existing] = await db.insert(mailContacts).values({ email: 'deja@exemple.test', emailNormalized: 'deja@exemple.test', city: null, phone: '01 00 00 00 00' }).returning();
  await db.insert(mailContacts).values({ email: 'parti@exemple.test', emailNormalized: 'parti@exemple.test', status: 'unsubscribed', consentStatus: 'refused' });
  await suppressEmail(db, { email: 'oppose@exemple.test', reason: 'opposition', source: 'test' });
  const [list] = await db.insert(mailLists).values({ name: 'Import test' }).returning();
  const raw = [
    ['Courriel', 'Société', 'Ville', 'Tel'],
    ['nouveau@exemple.test', 'Alpha', 'Cergy', ''],
    ['NOUVEAU@exemple.test', 'Alpha bis', '', ''],
    ['deja@exemple.test', 'Beta', 'Pontoise', '06 99 99 99 99'],
    ['parti@exemple.test', 'Gamma', 'Paris', ''],
    ['oppose@exemple.test', 'Delta', 'Paris', ''],
    ['pas-une-adresse', 'Epsilon', '', ''],
    ['', 'Zeta', 'Osny', ''],
  ];
  const mapping = { '0': 'email', '1': 'companyName', '2': 'city', '3': 'phone' };
  const check = await checkImport(db, raw, 0, mapping);
  assert.equal(check.invalid, 1);
  assert.equal(check.duplicatesInFile, 1);
  assert.equal(check.excluded, 2);
  const report = await executeImport(db, {
    importId: '00000000-0000-4000-8000-000000000001',
    raw,
    headerRow: 0,
    mapping,
    options: { duplicateMode: 'fill', listId: list!.id, source: 'Import test', consentStatus: 'opt_in', consentProof: 'Salon BTP 2026, bulletin signé', collectedAt: '2026-12-01', includeWithoutEmail: true },
  });
  assert.equal(report.analysed, 7);
  assert.equal(report.added, 2);
  assert.equal(report.updated, 1);
  assert.equal(report.duplicatesInFile, 1);
  assert.equal(report.invalid, 1);
  assert.equal(report.excluded, 2);
  assert.equal(report.withoutEmail, 1);
  const [upd] = await db.select().from(mailContacts).where(eq(mailContacts.id, existing!.id));
  assert.equal(upd!.city, 'Pontoise', 'champ vide complété');
  assert.equal(upd!.phone, '01 00 00 00 00', 'champ rempli conservé en mode « compléter »');
  const [parti] = await db.select().from(mailContacts).where(eq(mailContacts.emailNormalized, 'parti@exemple.test'));
  assert.equal(parti!.status, 'unsubscribed');
  assert.equal(parti!.consentStatus, 'refused');
  assert.equal((await db.select().from(mailContacts).where(eq(mailContacts.emailNormalized, 'oppose@exemple.test'))).length, 0);
  const members = await db.select().from(mailListMembers).where(eq(mailListMembers.listId, list!.id));
  assert.equal(members.length, 3);
});
