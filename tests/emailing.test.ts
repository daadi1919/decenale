/**
 * Tests du module Emailing & Prospection : fonctions pures uniquement (aucun réseau ni base).
 * Les tests avec base de données sont dans emailing-engine.test.ts.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { parseCsv, detectDelimiter, decodeText, parseSpreadsheet, writeXlsxSheets, readXls } from '../src/lib/emailing/spreadsheet.ts';
import { autoMap, detectHeaderRow, mapRow, mergeDraft, normalizeDate, normalizePhone, normalizePostalCode, departmentFromPostalCode, fieldForHeader } from '../src/lib/emailing/mapping.ts';
import { isValidEmail, normalizeEmail, renderTemplate, sanitizeEmailHtml, variablesIn, htmlToText } from '../src/lib/emailing/text.ts';
import { renderMessage, SAMPLE_CONTACT } from '../src/lib/emailing/engine/render.ts';
import { checkEligibility } from '../src/lib/emailing/engine/eligibility.ts';
import { evaluateQuota } from '../src/lib/emailing/engine/quota.ts';
import { pacedTarget, zoned, quotaKeys, estimateEnd, inWindow } from '../src/lib/emailing/schedule.ts';
import { encryptSecret, decryptSecret, parseMasterKey, secretHint, unsubscribeToken, verifyUnsubscribeToken } from '../src/lib/emailing/crypto.ts';
import { verifySvixSignature, classifyResendError, parseResendEvent } from '../src/lib/emailing/providers/resend.ts';
import { canMail, canManageSecrets, nextMessageStatus, parseMailSettings, canCampaign } from '../src/lib/emailing/config.ts';
import { ADMIN_MENU, resolveMenu } from '../src/lib/admin/menu.ts';

/* ───────────── Fichiers d'import ───────────── */

test('CSV : séparateur point-virgule, guillemets, retours à la ligne et BOM', () => {
  const buf = Buffer.from('\uFEFFNom;Courriel;Note\r\n"Dupont";jean@ex.fr;"ligne 1\nligne 2"\r\nMartin;"marie@ex.fr";"dit ""bonjour"""\r\n', 'utf8');
  const { text, encoding } = decodeText(buf);
  assert.equal(encoding, 'utf-8');
  assert.equal(detectDelimiter(text), ';');
  const rows = parseCsv(text);
  assert.deepEqual(rows[1], ['Dupont', 'jean@ex.fr', 'ligne 1\nligne 2']);
  assert.equal(rows[2]![2], 'dit "bonjour"');
});

test('CSV Windows-1252 (export Excel) décodé sans perte des accents', () => {
  const buf = Buffer.from([0x53, 0x6f, 0x63, 0x69, 0xe9, 0x74, 0xe9, 0x3b, 0x56, 0x69, 0x6c, 0x6c, 0x65, 0x0a, 0x45, 0x6c, 0x65, 0x63, 0x3b, 0xc9, 0x76, 0x72, 0x79]);
  const p = parseSpreadsheet(buf, 'x.csv');
  assert.equal(p.encoding, 'windows-1252');
  assert.deepEqual(p.sheets[0]!.rows[0], ['Société', 'Ville']);
  assert.equal(p.sheets[0]!.rows[1]![1], 'Évry');
});

test('CSV aux structures différentes : colonnes dans un autre ordre, noms différents', () => {
  const a = parseSpreadsheet(Buffer.from('Email,Société,CP\nA@EX.FR,Alpha,95000\n'), 'a.csv').sheets[0]!.rows;
  const b = parseSpreadsheet(Buffer.from('Code postal\tEntreprise\tMail\tTel\n75001\tBeta\tb@ex.fr\t0612345678\n'), 'b.csv').sheets[0]!.rows;
  const ma = autoMap(a[0]!, a.slice(1));
  const mb = autoMap(b[0]!, b.slice(1));
  assert.deepEqual(ma, { '0': 'email', '1': 'companyName', '2': 'postalCode' });
  assert.deepEqual(mb, { '0': 'postalCode', '1': 'companyName', '2': 'email', '3': 'phone' });
  const ra = mapRow(a[1]!, ma, 2);
  const rb = mapRow(b[1]!, mb, 2);
  assert.equal(ra.draft.emailNormalized, 'a@ex.fr');
  assert.equal(ra.draft.department, '95');
  assert.equal(rb.draft.companyName, 'Beta');
  assert.equal(rb.draft.phone, '06 12 34 56 78');
});

test('correspondances d’en-têtes connues et détection par contenu', () => {
  for (const h of ['Email', 'Mail', 'Courriel', 'E-mail du gérant']) assert.equal(fieldForHeader(h), 'email');
  for (const h of ['Société', 'Entreprise', 'Company', 'Raison sociale']) assert.equal(fieldForHeader(h), 'companyName');
  for (const h of ['Téléphone', 'Tel', 'Phone']) assert.equal(fieldForHeader(h), 'phone');
  for (const h of ['CP', 'Code postal', 'ZIP']) assert.equal(fieldForHeader(h), 'postalCode');
  const m = autoMap(['Colonne A', 'Colonne B'], [['x@ex.fr', '12345678900012'], ['y@ex.fr', '98765432100019']]);
  assert.deepEqual(m, { '0': 'email', '1': 'siret' });
});

test('ligne d’en-têtes détectée après des lignes de titre', () => {
  const rows = [['Export du 12/03/2026'], [''], ['Raison sociale', 'Email', 'Ville'], ['Alpha', 'a@ex.fr', 'Paris']];
  assert.equal(detectHeaderRow(rows), 2);
});

test('XLSX avec plusieurs feuilles : toutes les feuilles listées et lues', () => {
  const buf = writeXlsxSheets([
    { name: 'Électriciens', rows: [['Email', 'Société'], ['e1@ex.fr', 'Élec 1']] },
    { name: 'Plombiers', rows: [['Nom', 'Courriel', 'CP'], ['Durand', 'p1@ex.fr', '95100'], ['Petit', 'p2@ex.fr', '95200']] },
  ]);
  const p = parseSpreadsheet(buf, 'x.xlsx');
  assert.equal(p.format, 'xlsx');
  assert.deepEqual(p.sheets.map((s) => s.name), ['Électriciens', 'Plombiers']);
  assert.equal(p.sheets[1]!.rows.length, 3);
  assert.equal(p.sheets[1]!.rows[2]![1], 'p2@ex.fr');
});

/** Classeur XLS (BIFF8 dans un conteneur OLE) minimal, construit pour le test. */
function buildXls(sheets: { name: string; rows: (string | number)[][] }[]): Buffer {
  const rec = (type: number, data: Buffer) => {
    const h = Buffer.alloc(4);
    h.writeUInt16LE(type, 0);
    h.writeUInt16LE(data.length, 2);
    return Buffer.concat([h, data]);
  };
  const strings: string[] = [];
  const idx = (s: string) => (strings.includes(s) ? strings.indexOf(s) : strings.push(s) - 1);
  const sheetStreams = sheets.map((s) => {
    const parts = [rec(0x0809, Buffer.from([0x00, 0x06, 0x10, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))];
    s.rows.forEach((r, ri) =>
      r.forEach((v, ci) => {
        if (typeof v === 'number') {
          const b = Buffer.alloc(14);
          b.writeUInt16LE(ri, 0);
          b.writeUInt16LE(ci, 2);
          b.writeDoubleLE(v, 6);
          parts.push(rec(0x0203, b));
        } else {
          const b = Buffer.alloc(10);
          b.writeUInt16LE(ri, 0);
          b.writeUInt16LE(ci, 2);
          b.writeUInt32LE(idx(v), 6);
          parts.push(rec(0x00fd, b));
        }
      }),
    );
    parts.push(rec(0x000a, Buffer.alloc(0)));
    return Buffer.concat(parts);
  });
  const sstBody = Buffer.concat([Buffer.alloc(8), ...strings.map((s) => {
    const b = Buffer.alloc(3 + s.length * 2);
    b.writeUInt16LE(s.length, 0);
    b[2] = 1;
    b.write(s, 3, 'utf16le');
    return b;
  })]);
  sstBody.writeUInt32LE(strings.length, 0);
  sstBody.writeUInt32LE(strings.length, 4);
  // Le SST est découpé en deux enregistrements (SST + CONTINUE) au milieu d'une chaîne.
  const cut = Math.min(sstBody.length - 4, 8 + 3 + 4);
  const sstRecs = Buffer.concat([rec(0x00fc, sstBody.subarray(0, cut)), rec(0x003c, Buffer.concat([Buffer.from([1]), sstBody.subarray(cut)]))]);
  const bound = (name: string) => {
    const b = Buffer.alloc(8 + name.length * 2);
    b[6] = name.length;
    b[7] = 1;
    b.write(name, 8, 'utf16le');
    return b;
  };
  const bof = rec(0x0809, Buffer.from([0x00, 0x06, 0x05, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
  const bounds = sheets.map((s) => rec(0x0085, bound(s.name)));
  const globalsLen = bof.length + bounds.reduce((a, b) => a + b.length, 0) + sstRecs.length + 4;
  let pos = globalsLen;
  sheets.forEach((_, i) => {
    bounds[i]!.writeUInt32LE(pos, 4);
    pos += sheetStreams[i]!.length;
  });
  let wb = Buffer.concat([bof, ...bounds, sstRecs, rec(0x000a, Buffer.alloc(0)), ...sheetStreams]);
  if (wb.length < 4096) wb = Buffer.concat([wb, Buffer.alloc(4096 - wb.length)]);
  // Conteneur CFB : en-tête, 1 secteur FAT, 1 secteur répertoire, flux du classeur.
  const S = 512;
  const dataSectors = Math.ceil(wb.length / S);
  const header = Buffer.alloc(S);
  header.writeUInt32LE(0xe011cfd0, 0);
  header.writeUInt32LE(0xe11ab1a1, 4);
  header.writeUInt16LE(0x3e, 0x18);
  header.writeUInt16LE(3, 0x1a);
  header.writeUInt16LE(0xfffe, 0x1c);
  header.writeUInt16LE(9, 0x1e);
  header.writeUInt16LE(6, 0x20);
  header.writeUInt32LE(1, 0x2c);
  header.writeUInt32LE(1, 0x30);
  header.writeUInt32LE(4096, 0x38);
  header.writeUInt32LE(0xfffffffe, 0x3c);
  header.writeUInt32LE(0xfffffffe, 0x44);
  for (let i = 0; i < 109; i++) header.writeUInt32LE(0xffffffff, 0x4c + i * 4);
  header.writeUInt32LE(0, 0x4c);
  const fat = Buffer.alloc(S, 0xff);
  fat.writeUInt32LE(0xfffffffd, 0);
  fat.writeUInt32LE(0xfffffffe, 4);
  for (let i = 0; i < dataSectors; i++) fat.writeUInt32LE(i === dataSectors - 1 ? 0xfffffffe : 3 + i, (2 + i) * 4);
  const dir = Buffer.alloc(S);
  const entry = (off: number, name: string, type: number, start: number, size: number) => {
    dir.write(name, off, 'utf16le');
    dir.writeUInt16LE((name.length + 1) * 2, off + 0x40);
    dir[off + 0x42] = type;
    dir.writeUInt32LE(0xffffffff, off + 0x44);
    dir.writeUInt32LE(0xffffffff, off + 0x48);
    dir.writeUInt32LE(type === 5 ? 1 : 0xffffffff, off + 0x4c);
    dir.writeUInt32LE(start, off + 0x74);
    dir.writeUInt32LE(size, off + 0x78);
  };
  entry(0, 'Root Entry', 5, 0xfffffffe, 0);
  entry(128, 'Workbook', 2, 2, wb.length);
  const data = Buffer.concat([wb, Buffer.alloc(dataSectors * S - wb.length)]);
  return Buffer.concat([header, fat, dir, data]);
}

test('XLS binaire (Excel 97-2003) avec plusieurs feuilles et chaîne coupée par CONTINUE', () => {
  const buf = buildXls([
    { name: 'Maçons', rows: [['Société', 'Email', 'SIRET'], ['Maçonnerie Exemple', 'm@ex.fr', 12345678900012]] },
    { name: 'Couvreurs', rows: [['Courriel'], ['c@ex.fr']] },
  ]);
  const sheets = readXls(buf);
  assert.deepEqual(sheets.map((s) => s.name), ['Maçons', 'Couvreurs']);
  assert.deepEqual(sheets[0]!.rows[1], ['Maçonnerie Exemple', 'm@ex.fr', '12345678900012']);
  assert.equal(parseSpreadsheet(buf, 'f.xls').format, 'xls');
});

test('« XLS » qui est en réalité un tableau HTML', () => {
  const p = parseSpreadsheet(Buffer.from('<html><table><tr><th>Email</th><th>Ville</th></tr><tr><td>a@ex.fr</td><td>Saint-&Eacute;tienne &amp; co</td></tr></table></html>'), 'export.xls');
  assert.equal(p.format, 'html');
  assert.equal(p.sheets[0]!.rows[1]![0], 'a@ex.fr');
});

test('normalisations : code postal, département, téléphone, dates', () => {
  assert.equal(normalizePostalCode('1000'), '01000');
  assert.equal(departmentFromPostalCode('20090'), '2A');
  assert.equal(departmentFromPostalCode('97400'), '974');
  assert.equal(normalizePhone('+33 6 12 34 56 78'), '06 12 34 56 78');
  assert.equal(normalizeDate('05/03/2026'), '2026-03-05');
  assert.equal(normalizeDate('45658'), '2025-01-01');
  assert.equal(normalizeDate('31/02/2026'), null);
});

test('doublon : « compléter » ne remplace pas, « mettre à jour » remplace, jamais le statut', () => {
  const existing = { city: 'Paris', phone: null, status: 'unsubscribed', tags: ['a'], notes: '' };
  const fill = mergeDraft(existing, { city: 'Lyon', phone: '06 00 00 00 00', tags: ['b'] }, 'fill');
  assert.deepEqual(fill, { phone: '06 00 00 00 00', tags: ['a', 'b'] });
  const upd = mergeDraft(existing, { city: 'Lyon' }, 'update');
  assert.deepEqual(upd, { city: 'Lyon' });
  assert.ok(!('status' in upd));
});

/* ───────────── Adresses et variables ───────────── */

test('validation des adresses e-mail', () => {
  for (const ok of ['a@ex.fr', 'Prenom.Nom+tag@sous.domaine.com', ' mailto:x@ex.io ']) assert.ok(isValidEmail(ok), ok);
  for (const ko of ['a@ex', 'a@@ex.fr', 'a b@ex.fr', '.a@ex.fr', 'a..b@ex.fr', 'a@ex.f', '']) assert.ok(!isValidEmail(ko), ko);
  assert.equal(normalizeEmail(' Jean@EX.fr '), 'jean@ex.fr');
});

test('variables : personnalisation, valeur de remplacement, variable manquante détectée', () => {
  const r = renderTemplate('Bonjour {{civilite}} {{nom}}, {{prenom|cher artisan}} — {{ville}}', { civilite: 'M.', nom: 'Dupont', prenom: '', ville: '' });
  assert.equal(r.output, 'Bonjour M. Dupont, cher artisan — ');
  assert.deepEqual(r.missing, ['ville']);
  const f = renderTemplate('{{ville}}', { ville: '' }, { fallbacks: { ville: 'votre ville' } });
  assert.equal(f.output, 'votre ville');
  assert.deepEqual(f.missing, []);
  assert.deepEqual(variablesIn('{{a}} {{ b |x}}', '{{A}}'), ['a', 'b']);
  assert.equal(renderTemplate('<p>{{nom}}</p>', { nom: '<b>X</b>' }, { html: true }).output, '<p>&lt;b&gt;X&lt;/b&gt;</p>');
});

test('rendu complet : aucun e-mail produit avec une variable non résolue', () => {
  const settings = parseMailSettings({ general: { companyName: 'MisterDécennale', legalAddress: '1 rue X, 75001 Paris' } });
  const version = { subject: 'Offre pour {{raison_sociale}}', html: '<p>Bonjour {{prenom}}, {{champ_inconnu}}</p>', text: '' };
  const bad = renderMessage({ version, contact: SAMPLE_CONTACT, customDefs: [], settings, unsubscribeUrl: 'https://x/u', quoteUrl: 'https://x/devis' });
  assert.equal(bad.ok, false);
  assert.deepEqual(!bad.ok && bad.missing, ['champ_inconnu']);
  const good = renderMessage({ version: { ...version, html: '<p>Bonjour {{prenom}} ({{code_naf}}), {{secteur}}</p>' }, contact: { ...SAMPLE_CONTACT, customFields: {} }, customDefs: [{ key: 'secteur', fallback: 'votre secteur' }], settings, unsubscribeUrl: 'https://x/u/tok', quoteUrl: 'https://x/devis' });
  assert.ok(good.ok);
  if (good.ok) {
    assert.equal(good.subject, 'Offre pour Exemple Bâtiment SARL');
    assert.match(good.html, /Bonjour Jean \(43\.21A\), votre secteur/);
    // Pied de page obligatoire avec désinscription et identité de l'expéditeur.
    assert.match(good.html, /https:\/\/x\/u\/tok/);
    assert.match(good.text, /MisterDécennale — 1 rue X/);
    assert.ok(!/\{\{/.test(good.html + good.text + good.subject));
  }
});

test('nettoyage du HTML de l’éditeur', () => {
  const s = sanitizeEmailHtml('<p onclick="x()">A<script>alert(1)</script><a href="javascript:alert(1)">l</a><img src="data:image/png;base64,AAA"><iframe src="x"></iframe></p>');
  assert.ok(!/script|onclick|javascript|iframe/i.test(s));
  assert.match(s, /data:image\/png/);
  assert.equal(htmlToText('<p>Bonjour</p><p><a href="https://x.fr">site</a></p>'), 'Bonjour\nsite (https://x.fr)');
});

/* ───────────── Éligibilité ───────────── */

test('éligibilité : Resend exige un consentement explicite justifié (pas de prospection à froid)', () => {
  const now = new Date('2026-12-21T10:00:00Z');
  const base = { status: 'active', consentStatus: 'opt_in', consentProof: 'Formulaire du 01/12/2026', emailNormalized: 'a@ex.fr', lastSentAt: null };
  assert.deepEqual(checkEligibility({ contact: base, suppressed: false, requiresOptIn: true, minDaysBetween: 7, now }), { ok: true });
  assert.equal((checkEligibility({ contact: { ...base, consentStatus: 'legitimate_interest' }, suppressed: false, requiresOptIn: true, minDaysBetween: 7, now }) as { reason: string }).reason, 'no_consent');
  assert.equal((checkEligibility({ contact: { ...base, consentProof: '' }, suppressed: false, requiresOptIn: true, minDaysBetween: 7, now }) as { reason: string }).reason, 'no_proof');
  // Un futur fournisseur B2B pourra accepter l'intérêt légitime.
  assert.deepEqual(checkEligibility({ contact: { ...base, consentStatus: 'legitimate_interest' }, suppressed: false, requiresOptIn: false, minDaysBetween: 7, now }), { ok: true });
  assert.equal((checkEligibility({ contact: base, suppressed: true, requiresOptIn: true, minDaysBetween: 7, now }) as { reason: string }).reason, 'suppressed');
  const recent = checkEligibility({ contact: { ...base, lastSentAt: new Date('2026-12-18T10:00:00Z') }, suppressed: false, requiresOptIn: true, minDaysBetween: 7, now });
  assert.equal((recent as { reason: string }).reason, 'recent');
});

/* ───────────── Quotas et calendrier ───────────── */

test('quotas : plafonds global, fournisseur (envois externes inclus), mensuel et campagne', () => {
  const keys = { business: 'b', providerDay: 'pd', providerMonth: 'pm', campaign: 'c' };
  const limits = { businessDaily: 100, monthly: 3000, providerDailyCap: 100, providerMonthlyCap: 3000, reservedOther: 0, campaignDaily: 60 };
  const row = (key: string, count: number, observed: number | null = null, exhausted = false) => ({ key, count, observed, exhausted });
  assert.deepEqual(evaluateQuota([row('b', 99)], keys, limits), { ok: true });
  assert.deepEqual(evaluateQuota([row('b', 100)], keys, limits), { ok: false, scope: 'business_daily' });
  assert.deepEqual(evaluateQuota([row('b', 10), row('pd', 10, 100)], keys, limits), { ok: false, scope: 'provider_daily' });
  assert.deepEqual(evaluateQuota([row('b', 10), row('pd', 95)], keys, { ...limits, reservedOther: 5 }), { ok: false, scope: 'provider_daily' });
  assert.deepEqual(evaluateQuota([row('pm', 3000)], keys, limits), { ok: false, scope: 'monthly' });
  assert.deepEqual(evaluateQuota([row('pm', 0, null, true)], keys, limits), { ok: false, scope: 'monthly' });
  assert.deepEqual(evaluateQuota([row('c', 60)], keys, limits), { ok: false, scope: 'campaign_daily' });
});

test('fuseaux : jour métier à Paris, jour fournisseur en UTC', () => {
  const t = new Date('2026-12-20T23:30:00Z'); // 00h30 à Paris le 21
  assert.equal(zoned(t, 'Europe/Paris').day, '2026-12-21');
  const k = quotaKeys(t, 'Europe/Paris', 'resend', 'UTC');
  assert.equal(k.business, 'biz:day:2026-12-21');
  assert.equal(k.providerDay, 'prov:resend:day:2026-12-20');
  // Heure d'été : 08h00 UTC = 10h00 à Paris en juillet.
  assert.equal(zoned(new Date('2026-07-01T08:00:00Z'), 'Europe/Paris').minutes, 600);
});

test('répartition progressive sur la plage horaire', () => {
  const w = { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' };
  const at = (h: string) => new Date(`2026-12-21T${h}:00+01:00`);
  assert.equal(pacedTarget(100, w, at('09:00'), 'Europe/Paris'), 2);
  assert.equal(pacedTarget(100, w, at('13:30'), 'Europe/Paris'), 52);
  assert.equal(pacedTarget(100, w, at('17:55'), 'Europe/Paris'), 100);
  assert.ok(inWindow(at('10:00'), 'Europe/Paris', w));
  assert.ok(!inWindow(new Date('2026-12-19T10:00:00+01:00'), 'Europe/Paris', w)); // samedi
});

test('estimation de fin : 750 destinataires à 100 par jour = 8 jours ouvrés', () => {
  const r = estimateEnd({ remaining: 750, perDay: 100, start: new Date('2026-12-21T08:00:00Z'), tz: 'Europe/Paris', window: { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' } });
  assert.equal(r.days, 8);
  assert.equal(zoned(r.date!, 'Europe/Paris').day, '2026-12-30');
});

/* ───────────── Sécurité ───────────── */

test('chiffrement AES-256-GCM : aller-retour, AAD, altération et mauvaise clé refusées', () => {
  const key = parseMasterKey(Buffer.alloc(32, 7).toString('base64'))!;
  const other = parseMasterKey('a'.repeat(64))!;
  const secret = 're_test_0123456789abcdef';
  const enc = encryptSecret(secret, 'emailing:resend:api_key', key);
  assert.ok(!enc.includes(secret));
  assert.notEqual(enc, encryptSecret(secret, 'emailing:resend:api_key', key));
  assert.equal(decryptSecret(enc, 'emailing:resend:api_key', key), secret);
  assert.equal(decryptSecret(enc, 'emailing:resend:webhook_secret', key), null);
  assert.equal(decryptSecret(enc, 'emailing:resend:api_key', other), null);
  const parts = enc.split('.');
  parts[3] = Buffer.from('x' + Buffer.from(parts[3]!, 'base64').toString('latin1').slice(1), 'latin1').toString('base64');
  assert.equal(decryptSecret(parts.join('.'), 'emailing:resend:api_key', key), null);
  assert.equal(secretHint(secret), 're_…cdef');
  assert.equal(parseMasterKey('trop-courte'), null);
});

test('jeton de désinscription signé', () => {
  const secret = 'x'.repeat(40);
  const id = '3f1c2b8e-6c1d-4c8a-9e57-2f4b6d8a1c00';
  const t = unsubscribeToken(id, secret);
  assert.equal(verifyUnsubscribeToken(t, secret), id);
  assert.equal(verifyUnsubscribeToken(t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A'), secret), null);
  assert.equal(verifyUnsubscribeToken(t, 'y'.repeat(40)), null);
});

test('webhooks : signature Svix vérifiée, horodatage borné', () => {
  const secretBytes = Buffer.from('secret-de-test-webhook-32-octets!');
  const secret = `whsec_${secretBytes.toString('base64')}`;
  const body = JSON.stringify({ type: 'email.delivered', created_at: '2026-12-21T10:00:00Z', data: { email_id: 'abc' } });
  const ts = '1797840000';
  const sig = createHmac('sha256', secretBytes).update(`msg_1.${ts}.${body}`).digest('base64');
  const h = (s: string) => ({ id: 'msg_1', timestamp: ts, signature: s });
  assert.ok(verifySvixSignature(secret, body, h(`v1,AAAA v1,${sig}`), Number(ts) + 10));
  assert.ok(!verifySvixSignature(secret, body + ' ', h(`v1,${sig}`), Number(ts)));
  assert.ok(!verifySvixSignature(secret, body, h(`v1,${sig}`), Number(ts) + 3600));
  const ev = parseResendEvent(body, 'msg_1')!;
  assert.equal(ev.type, 'delivered');
  assert.equal(ev.providerMessageId, 'abc');
});

test('classification des erreurs Resend', () => {
  assert.equal(classifyResendError(429, 'daily_quota_exceeded', '', 0).kind, 'quota_exceeded');
  assert.equal(classifyResendError(429, 'rate_limit_exceeded', '', 2).kind, 'rate_limited');
  assert.equal(classifyResendError(403, 'validation_error', 'domain is not verified', 0).kind, 'config_error');
  assert.equal(classifyResendError(422, 'invalid_parameter', '', 0).kind, 'rejected');
  const t = classifyResendError(500, 'application_error', '', 0);
  assert.ok(t.kind === 'temporary' && t.ambiguous);
});

test('statuts : un événement tardif ne fait pas régresser un message', () => {
  assert.equal(nextMessageStatus('delivered', 'accepted'), 'delivered');
  assert.equal(nextMessageStatus('accepted', 'delivered'), 'delivered');
  assert.equal(nextMessageStatus('delivered', 'complained'), 'complained');
  assert.ok(canCampaign('pause', 'active') && !canCampaign('activate', 'active'));
});

/* ───────────── Droits et menu ───────────── */

test('droits : administrateur seul par défaut, clés API réservées aux administrateurs', () => {
  const s = parseMailSettings({});
  assert.equal(s.enabled, false);
  assert.equal(s.sending.dailyLimit, 100);
  assert.equal(s.sending.timezone, 'Europe/Paris');
  assert.ok(canMail('admin', 'mail:settings', s.rolePermissions));
  assert.ok(!canMail('sales', 'mail:read', s.rolePermissions));
  assert.ok(canMail('sales', 'mail:read', { sales: ['mail:read'] }));
  assert.ok(canManageSecrets('admin') && !canManageSecrets('editor'));
});

test('menu : rubrique « Emailing & Prospection » de premier niveau avec ses neuf sous-menus', () => {
  const cat = ADMIN_MENU.find((c) => c.id === 'emailing');
  assert.ok(cat);
  assert.equal(cat.label, 'Emailing & Prospection');
  assert.deepEqual(cat.links.map((l) => l.label), ['Tableau de bord', 'Contacts', 'Listes de contacts', 'Importations', 'Campagnes', 'Modèles d’e-mails', 'Historique des envois', 'Liste d’exclusion', 'Configuration']);
  // Aucune autre catégorie ne contient de lien vers le module.
  assert.ok(ADMIN_MENU.filter((c) => c.id !== 'emailing').every((c) => c.links.every((l) => !l.href.startsWith('/admin/emailing'))));
  const none = resolveMenu(ADMIN_MENU, (p) => !('mail' in p));
  assert.ok(!none.some((c) => c.id === 'emailing'));
});

void deflateRawSync;
