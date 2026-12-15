/**
 * Tests du module « Veille et prospection » : fonctions pures (aucun accès réseau ni base).
 * Les données utilisées sont synthétiques.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { departmentFromPostalCode, formatPhoneFr, isoDate, normalizeEmail, normalizePhone, normalizeUrl, personKey, splitList } from '../src/lib/veille/normalize.ts';
import { computeScore, evaluateCondition, matchesCommercialCriteria } from '../src/lib/veille/rules.ts';
import { nextRun, isValidTime } from '../src/lib/veille/schedule.ts';
import { canVeille } from '../src/lib/veille/permissions.ts';
import { parseVeilleSettings } from '../src/lib/veille/settings.ts';
import { matchCampaign, nafKey, shouldCreateOpportunity } from '../src/lib/veille/engine/campaign.ts';
import { eventsFromChanges, mergeFields } from '../src/lib/veille/engine/store.ts';
import { enrichmentDone, nextDelayHours } from '../src/lib/veille/engine/enrich.ts';
import { bodaccEvents, bodaccFamilies } from '../src/lib/veille/connectors/bodacc.ts';
import { buildSireneQuery, mapSirene } from '../src/lib/veille/connectors/insee-sirene.ts';
import { mapRechercheResult } from '../src/lib/veille/connectors/recherche-entreprises.ts';
import { extractFromHtml, robotsAllows } from '../src/lib/veille/connectors/website.ts';
import { normalizeNafCode, nafLevel, parseCsv, parseNafRows } from '../src/lib/veille/naf-import.ts';
import { readXlsx, writeXlsx } from '../src/lib/veille/xlsx.ts';
import { decryptJson, encryptJson } from '../src/lib/veille/secrets.ts';
import { makeReference } from '../src/lib/leads/reference.ts';
import type { CollectQuery } from '../src/lib/veille/connectors/types.ts';
import { fmtDate, fmtDateTime, fmtDuration } from '../src/lib/veille/format.ts';

/* ───── Normalisation ───── */

test('téléphones : normalisation E.164 sans correction devinée', () => {
  assert.equal(normalizePhone('01 23 45 67 89'), '+33123456789');
  assert.equal(normalizePhone('+33 6 12 34 56 78'), '+33612345678');
  assert.equal(normalizePhone('0033123456789'), '+33123456789');
  assert.equal(normalizePhone('12 34'), null);
  assert.equal(normalizePhone('0023456789'), null);
  assert.equal(formatPhoneFr('+33123456789'), '01 23 45 67 89');
});

test('e-mails, URL, listes et dates', () => {
  assert.equal(normalizeEmail('mailto:Contact@Exemple.FR?subject=x'), 'contact@exemple.fr');
  assert.equal(normalizeEmail('pas-un-email'), null);
  assert.ok(normalizeUrl('Exemple.fr/')?.startsWith('https://exemple.fr'));
  assert.deepEqual(splitList(' 69, 01 ;2A\n'), ['69', '01', '2A']);
  assert.equal(isoDate('2024-03-05'), '2024-03-05');
  assert.equal(isoDate('9999-01-01'), null);
  assert.equal(departmentFromPostalCode('69003'), '69');
  assert.equal(personKey('Dupont', 'Jean Marie'), personKey('DUPONT', 'jean marie'));
});

test('codes NAF : normalisation, niveau, clé de comparaison', () => {
  assert.equal(normalizeNafCode('4321a'), '43.21A');
  assert.equal(normalizeNafCode('43.21 A'), '43.21A');
  assert.equal(normalizeNafCode('F'), 'F');
  assert.equal(normalizeNafCode('xyz'), null);
  assert.equal(nafLevel('43.21A'), 'sous-classe');
  assert.equal(nafLevel('43.2'), 'groupe');
  assert.equal(nafKey('43.21A'), '4321A');
});

/* ───── Règles et scoring ───── */

test('conditions : opérateurs', () => {
  const facts = { nafCode: '43.21A', department: '69', ageMonths: 4, hasPhone: false, eventTypes: ['company_created'] };
  assert.ok(evaluateCondition({ field: 'department', operator: 'in', value: '69, 01' }, facts));
  assert.ok(evaluateCondition({ field: 'nafCode', operator: 'starts_with', value: '43.2' }, facts));
  assert.ok(evaluateCondition({ field: 'ageMonths', operator: 'lte', value: '6' }, facts));
  assert.ok(!evaluateCondition({ field: 'ageMonths', operator: 'gte', value: '' }, facts));
  assert.ok(evaluateCondition({ field: 'hasPhone', operator: 'is_false' }, facts));
  assert.ok(evaluateCondition({ field: 'eventTypes', operator: 'equals', value: 'company_created' }, facts));
  assert.ok(!matchesCommercialCriteria(facts, [], [{ field: 'department', operator: 'equals', value: '69' }]));
});

test('scoring : aucun critère = aucun score, seuils optionnels', () => {
  const facts = { department: '69', hasEmail: true };
  assert.deepEqual(computeScore(facts, [], []), { score: null, matched: [], priorityId: null, qualified: null });
  const criteria = [
    { id: '1', name: 'Rhône', enabled: true, condition: { field: 'department' as const, operator: 'equals' as const, value: '69' }, weight: 10 },
    { id: '2', name: 'E-mail', enabled: true, condition: { field: 'hasEmail' as const, operator: 'is_true' as const }, weight: 5 },
    { id: '3', name: 'Inactif', enabled: false, condition: { field: 'hasEmail' as const, operator: 'is_true' as const }, weight: 100 },
  ];
  const noThreshold = computeScore(facts, criteria, []);
  assert.equal(noThreshold.score, 15);
  assert.equal(noThreshold.qualified, null);
  const r = computeScore(facts, criteria, [
    { minScore: 10, priorityId: 'p-moy', qualifies: true },
    { minScore: 50, priorityId: 'p-haute', qualifies: true },
  ]);
  assert.equal(r.priorityId, 'p-moy');
  assert.equal(r.qualified, true);
});

/* ───── Campagnes ───── */

const baseFacts = {
  nafCode: '43.21A',
  legalFormCode: '5710',
  department: '69',
  postalCode: '69003',
  cityCode: '69383',
  region: '84',
  adminStatus: 'A',
  workforceRange: null,
  creationDate: '2026-11-20',
};

test('rapprochement campagne : NAF, zone, ancienneté, période', () => {
  const now = new Date('2026-12-14T10:00:00Z');
  const rc = { nafSet: new Set(['4321A']), departments: ['69'], criteria: {} };
  assert.deepEqual(matchCampaign(baseFacts, rc, now), { ok: true, reason: null });
  assert.equal(matchCampaign({ ...baseFacts, nafCode: '47.11A' }, rc, now).ok, false);
  assert.equal(matchCampaign(baseFacts, { ...rc, nafSet: new Set() }, now).ok, false, 'aucun code = aucune entreprise');
  assert.equal(matchCampaign({ ...baseFacts, department: '75' }, rc, now).reason, 'Hors zone géographique');
  assert.equal(matchCampaign({ ...baseFacts, department: '75' }, { ...rc, departments: [], criteria: { wholeCountry: true } }, now).ok, true);
  assert.equal(matchCampaign(baseFacts, { ...rc, criteria: { minAgeMonths: 3 } }, now).ok, false);
  assert.equal(matchCampaign(baseFacts, { ...rc, criteria: { periodFrom: '2026-12-01' } }, now).ok, false);
  assert.equal(matchCampaign({ ...baseFacts, nafCode: '47.11A', declaredActivities: [{ codeApe: '4321A' }] }, rc, now).ok, true, 'activité secondaire déclarée');
  assert.equal(matchCampaign(baseFacts, { ...rc, criteria: { exclude: [{ field: 'legalFormCode', operator: 'equals', value: '5710' }] } }, now).reason, 'Critères commerciaux');
});

test('création automatique des opportunités selon le mode de la campagne', () => {
  const qualified = { score: 20, matched: [], priorityId: null, qualified: true };
  const notQualified = { ...qualified, qualified: false };
  assert.equal(shouldCreateOpportunity('manual', qualified, 'company_created', ['company_created']), false);
  assert.equal(shouldCreateOpportunity(undefined, qualified, 'company_created', ['company_created']), false);
  assert.equal(shouldCreateOpportunity('all_events', notQualified, 'company_created', ['company_created']), true);
  assert.equal(shouldCreateOpportunity('all_events', notQualified, 'cessation', ['company_created']), false);
  assert.equal(shouldCreateOpportunity('all_events', notQualified, 'cessation', []), true, 'aucun type coché = tous les événements');
  assert.equal(shouldCreateOpportunity('qualified', notQualified, 'company_created', ['company_created']), false);
  assert.equal(shouldCreateOpportunity('qualified', qualified, 'company_created', ['company_created']), true);
});

/* ───── Fusion des sources et événements ───── */

test('fusion : une source ne remplace que ses propres champs ou des champs vides', () => {
  const existing = { name: 'ALPHA BTP', nafCode: '43.21A', city: null };
  const r = mergeFields(existing, { name: 'insee-sirene', nafCode: 'insee-sirene' }, { name: 'ALPHA', nafCode: '43.22A', city: 'Lyon' }, 'inpi-rne');
  assert.equal(r.patch.name, undefined, 'champ détenu par une autre source');
  assert.equal(r.patch.city, 'Lyon');
  assert.equal(r.fieldSources.city, 'inpi-rne');
  const own = mergeFields(existing, { nafCode: 'insee-sirene' }, { nafCode: '43.22A' }, 'insee-sirene');
  assert.equal(own.patch.nafCode, '43.22A');
  assert.deepEqual(own.changes, [{ field: 'nafCode', old: '43.21A', new: '43.22A' }]);
  assert.deepEqual(mergeFields(null, {}, { name: '' }, 'x').patch, {}, 'valeur vide ignorée');
});

test('événements déduits des changements', () => {
  const ev = eventsFromChanges('123456789', [
    { field: 'adminStatus', old: 'A', new: 'C' },
    { field: 'nafCode', old: '43.21A', new: '43.22A' },
    { field: 'city', old: 'Lyon', new: 'Bron' },
  ]);
  assert.deepEqual(
    ev.map((e) => e.type),
    ['cessation', 'naf_change'],
  );
  assert.equal(ev[0]!.sourceRef, '123456789:cessation:C');
});

/* ───── Enrichissement ───── */

test('enrichissement : condition d’arrêt et délais', () => {
  assert.equal(enrichmentDone({ targets: ['phone', 'email'], stopWhen: 'all_found' }, new Set(['phone'])), false);
  assert.equal(enrichmentDone({ targets: ['phone', 'email'], stopWhen: 'any_found' }, new Set(['phone'])), true);
  assert.equal(nextDelayHours({ delaysHours: [0, 24, 168] }, 1), 24);
  assert.equal(nextDelayHours({ delaysHours: [0, 24, 168] }, 10), 168);
  assert.equal(nextDelayHours({ delaysHours: [] }, 3), 0);
});

test('site web : robots.txt et extraction des coordonnées publiées', () => {
  const robots = 'User-agent: *\nDisallow: /prive\nAllow: /prive/contact\n';
  assert.equal(robotsAllows(robots, '/prive/x'), false);
  assert.equal(robotsAllows(robots, '/prive/contact'), true);
  assert.equal(robotsAllows(robots, '/mentions-legales'), true);
  assert.equal(robotsAllows('User-agent: mdecennale-veille\nDisallow: /\n', '/'), false);
  const html = `<html><body><p>SIREN 123 456 789</p><a href="tel:+33123456789">Appeler</a>
    <a href="mailto:contact@alpha-btp.fr">Écrire</a><a href="/mentions-legales">Mentions légales</a>
    <a href="https://autre.example/contact">Ailleurs</a><script>var x="06 00 00 00 00"</script></body></html>`;
  const r = extractFromHtml(html, 'https://alpha-btp.fr/', '123456789');
  assert.equal(r.sirenFound, true);
  assert.ok(r.phones.includes('+33123456789'));
  assert.ok(r.emails.includes('contact@alpha-btp.fr'));
  assert.deepEqual(r.candidates, ['https://alpha-btp.fr/mentions-legales']);
  assert.equal(r.phones.some((p) => p.includes('06 00')), false, 'le contenu des scripts est ignoré');
});

/* ───── Connecteurs ───── */

test('BODACC : familles interrogées et événements issus des seuls champs présents', () => {
  assert.ok(bodaccFamilies(['company_created']).includes('creation'));
  const events = bodaccEvents({
    id: 'A202600001',
    familleavis: 'creation',
    dateparution: '2026-12-10',
    url_complete: 'https://www.bodacc.fr/annonce/A202600001',
    acte: JSON.stringify({ dateImmatriculation: '2026-12-01', dateCommencementActivite: '2026-12-02', creation: { categorieCreation: 'Création d’une entreprise' } }),
  });
  assert.deepEqual(
    events.map((e) => e.type),
    ['company_created', 'registered', 'activity_started'],
  );
  assert.equal(events[0]!.effectiveDate, '2026-12-01');
  assert.equal(events[0]!.publicationDate, '2026-12-10');
  assert.deepEqual(bodaccEvents({ id: 'B1', familleavis: 'radiation', dateparution: '2026-12-10' }).map((e) => e.type), ['deregistration']);
});

const query: CollectQuery = {
  nafByNomenclature: { 'naf-2025': ['43.21A'] },
  criteria: { postalCodes: ['69003'] },
  eventTypes: [],
  departments: ['69'],
  from: '2026-11-01',
  to: '2026-12-01',
  mode: 'initial',
  pageSize: 100,
};

test('Sirene : requête multicritère et repli NAF 2025 avant la bascule', () => {
  const { q } = buildSireneQuery(query, { switched: false, departments: ['69'] });
  assert.match(q, /activitePrincipaleNAF25UniteLegale:/);
  assert.match(q, /dateCreationUniteLegale:\[2026-11-01 TO 2026-12-01\]/);
  assert.match(q, /etablissementSiege:true/);
  assert.match(q, /codeCommuneEtablissement:/);
  assert.match(q, /codePostalEtablissement:/);
  const after = buildSireneQuery(query, { switched: true, departments: [] });
  assert.match(after.q, /activitePrincipaleUniteLegale:/);
  assert.throws(() => buildSireneQuery({ ...query, nafByNomenclature: { autre: ['1'] } }, { switched: false, departments: [] }));
});

test('Sirene : regroupement par SIREN et opposition (diffusion partielle)', () => {
  const recs = mapSirene(
    [
      {
        siren: '123456789',
        siret: '12345678900011',
        etablissementSiege: true,
        dateCreationEtablissement: '2026-11-20',
        uniteLegale: { denominationUniteLegale: 'ALPHA BTP', categorieJuridiqueUniteLegale: '5710', activitePrincipaleUniteLegale: '43.21A', dateCreationUniteLegale: '2026-11-20', etatAdministratifUniteLegale: 'A', statutDiffusionUniteLegale: 'O' },
        adresseEtablissement: { codePostalEtablissement: '69003', libelleCommuneEtablissement: 'LYON', codeCommuneEtablissement: '69383' },
        periodesEtablissement: [{ dateFin: null, etatAdministratifEtablissement: 'A' }],
      },
      {
        siren: '987654321',
        siret: '98765432100019',
        etablissementSiege: true,
        uniteLegale: { statutDiffusionUniteLegale: 'P' },
        adresseEtablissement: {},
        periodesEtablissement: [],
      },
    ] as never,
    true,
  );
  assert.equal(recs.length, 2);
  assert.equal(recs[0]!.fields.name, 'ALPHA BTP');
  assert.equal(recs[0]!.fields.department, '69');
  assert.equal(recs[0]!.optOut, null);
  assert.ok(recs[1]!.optOut, 'diffusion partielle : opposition à la prospection');
});

test('Recherche d’entreprises : marqueurs de non-diffusion et oppositions', () => {
  const restricted = mapRechercheResult({ siren: '111111111', nom_complet: '[NON-DIFFUSIBLE]', statut_diffusion: 'P', activite_principale: '53.20Z', siege: { commune: '69383', code_postal: '69003' } });
  assert.equal(restricted.fields.name, null, 'le marqueur n’est jamais stocké comme nom');
  assert.ok(restricted.optOut);
  assert.equal(restricted.fields.department, '69');
  const opposed = mapRechercheResult({ siren: '222222222', nom_complet: 'BETA', statut_diffusion: 'O', opposition_diffusion_commerciale: true, siege: {} });
  assert.match(opposed.optOut?.reason ?? '', /Opposition/);
  const open = mapRechercheResult({ siren: '333333333', nom_complet: 'GAMMA', statut_diffusion: 'O', siege: {} });
  assert.equal(open.optOut, null);
});

/* ───── Imports, exports, secrets ───── */

test('import NAF : liste simple et table de correspondance', () => {
  const list = parseNafRows(parseCsv('Code;Libellé\n43.21A;Travaux d’installation électrique\n4322A;Plomberie\n'));
  assert.equal(list.kind, 'codes');
  if (list.kind === 'codes') assert.deepEqual(list.codes.map((c) => c.code), ['43.21A', '43.22A']);
  const corr = parseNafRows([
    ['NAF rév. 2', 'Libellé', 'NAF 2025', 'Libellé', 'Type'],
    ['43.21A', 'Électricité', '43.21A', 'Électricité', '1-1'],
    ['43.22A', 'Plomberie', '43.22B', 'Plomberie', '1-n'],
  ]);
  assert.equal(corr.kind, 'correspondence');
  if (corr.kind === 'correspondence') {
    assert.equal(corr.links.length, 2);
    assert.equal(corr.links[1]!.to, '43.22B');
    assert.equal(corr.links[1]!.kind, '1-n');
  }
});

test('XLSX : écriture puis relecture', () => {
  const rows = [
    ['SIREN', 'Nom', 'Score'],
    ['123456789', 'Société « Test » & fils', 12],
  ];
  const back = readXlsx(writeXlsx(rows));
  assert.deepEqual(back, [
    ['SIREN', 'Nom', 'Score'],
    ['123456789', 'Société « Test » & fils', '12'],
  ]);
});

test('identifiants d’API chiffrés', () => {
  process.env.AUTH_SECRET ||= 'secret-de-test-suffisamment-long-pour-aes-256';
  const enc = encryptJson({ apiKey: 'abc' });
  assert.ok(!enc.includes('abc'));
  assert.deepEqual(decryptJson(enc), { apiKey: 'abc' });
  assert.deepEqual(decryptJson(null), {});
});

/* ───── Droits, paramètres, planification ───── */

test('droits : administrateur complet, aucun droit par défaut pour les autres rôles', () => {
  const s = parseVeilleSettings(undefined);
  assert.deepEqual(s.rolePermissions, { editor: [], sales: [] });
  assert.equal(canVeille('admin', 'veille:transfer', s.rolePermissions), true);
  assert.equal(canVeille('sales', 'veille:read', s.rolePermissions), false);
  assert.equal(canVeille('sales', 'veille:read', { sales: ['veille:read'] }), true);
  assert.equal(s.compliance.officersInTransfers, false);
  assert.equal(s.compliance.officersInExports, false);
});

test('planification : manuelle, intervalle, quotidienne (heure de Paris)', () => {
  const from = new Date('2026-12-14T10:00:00Z');
  assert.equal(nextRun({ mode: 'manual' }, from), null);
  assert.equal(nextRun(null, from), null);
  assert.equal(nextRun({ mode: 'interval', everyMinutes: 30 }, from)?.toISOString(), '2026-12-14T10:30:00.000Z');
  // 08:00 à Paris en hiver = 07:00 UTC, donc le lendemain.
  assert.equal(nextRun({ mode: 'daily', times: ['08:00'] }, from)?.toISOString(), '2026-12-15T07:00:00.000Z');
  assert.equal(nextRun({ mode: 'monthly', days: [1], times: ['06:30'] }, from)?.toISOString(), '2027-01-01T05:30:00.000Z');
  assert.ok(isValidTime('23:59'));
  assert.ok(!isValidTime('24:00'));
});

test('références : préfixe distinct pour les opportunités', () => {
  assert.match(makeReference(new Date('2026-12-14'), 'OP'), /^OP-2026-[A-Z0-9]{6}$/);
});

test('affichage des dates en heure de Paris (stockage UTC)', () => {
  // Lancement de la campagne : 23:23:43 UTC = 00:23:43 à Paris (heure d’hiver).
  assert.equal(fmtDateTime(new Date('2026-12-14T23:23:43Z'), { seconds: true }), '15/12/26 00:23:43');
  assert.equal(fmtDate('2026-12-14T23:30:00Z'), '15/12/2026');
  // Heure d’été : UTC+2.
  assert.equal(fmtDateTime('2026-07-01T10:00:00Z'), '01/07/26 12:00');
  assert.equal(fmtDateTime(null), '—');
  assert.equal(fmtDuration(38 * 60 * 1000 + 5000), '38 min 05 s');
  assert.equal(fmtDuration(3_900_000), '1 h 05 min');
});
