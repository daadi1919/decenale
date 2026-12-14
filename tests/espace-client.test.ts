/**
 * Tests de l'espace client : fonctions pures (moteur de questionnaires, correspondances,
 * fichiers, réglages, connecteurs). Aucun accès base ni réseau : `fetch` est simulé et les
 * données sont synthétiques (aucun partenaire réel, aucune déclaration réelle).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkDefinition, computeState, formatAnswer, getPath, setPath, validateAnswer } from '../src/lib/espace-client/questionnaire/engine.ts';
import type { QuestionDef, QuestionnaireDefinition, StoredAnswer } from '../src/lib/espace-client/questionnaire/types.ts';
import { buildPayload, castValue } from '../src/lib/espace-client/connectors/mapping.ts';
import { checkUpload, effectiveRules, safeFilename, sniffMime } from '../src/lib/espace-client/uploads.ts';
import { canEc, clientFacingState, makeClaimReference, parseEcSettings, renderTemplate } from '../src/lib/espace-client/config.ts';
import { classifyHttp, genericHttpConnector, normalizeResponse } from '../src/lib/espace-client/connectors/generic-http.ts';
import { kobaltConnector } from '../src/lib/espace-client/connectors/kobalt.ts';
import { CONNECTORS, manualConnector, readCredentials, writeCredentials } from '../src/lib/espace-client/connectors/registry.ts';
import { envConfigSchema, operationConfigSchema, OPERATION_KEYS, type PartnerRuntime } from '../src/lib/espace-client/connectors/types.ts';

const a = (value: unknown): StoredAnswer => ({ value });

/* ───── Moteur de questionnaires ───── */

const def: QuestionnaireDefinition = {
  questions: [
    { key: 'q1', type: 'single_choice', label: 'Q1', required: true, choices: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }] },
    { key: 'q2', type: 'short_text', label: 'Q2', required: false, rules: [{ id: 'r1', action: 'show', when: { mode: 'all', conditions: [{ source: 'answer', field: 'q1', op: 'eq', value: 'x' }] } }] },
    {
      key: 'q3',
      type: 'yes_no',
      label: 'Q3',
      required: true,
      rules: [
        { id: 'r2', action: 'request_document', documentLabel: 'Justificatif A', when: { mode: 'all', conditions: [{ source: 'answer', field: 'q3', op: 'is_true' }] } },
        { id: 'r3', action: 'end', when: { mode: 'all', conditions: [{ source: 'answer', field: 'q3', op: 'is_false' }] } },
      ],
    },
    { key: 'q4', type: 'date', label: 'Q4', required: true },
  ],
};

test('moteur : affichage conditionnel et question courante', () => {
  let s = computeState(def, {});
  assert.deepEqual(s.path, ['q1', 'q3', 'q4']);
  assert.equal(s.current, 'q1');
  s = computeState(def, { q1: a('x') });
  assert.deepEqual(s.path, ['q1', 'q2', 'q3', 'q4']);
  assert.equal(s.current, 'q2');
  s = computeState(def, { q1: a('y') });
  assert.equal(s.current, 'q3');
});

test('moteur : fin anticipée et justificatif demandé par une règle', () => {
  const ended = computeState(def, { q1: a('y'), q3: a(false) });
  assert.equal(ended.endedAt, 'q3');
  assert.equal(ended.current, null);
  assert.ok(!ended.path.includes('q4'));
  const doc = computeState(def, { q1: a('y'), q3: a(true) });
  assert.deepEqual(doc.documentRequests, [{ questionKey: 'q3', label: 'Justificatif A' }]);
  assert.equal(doc.current, 'q4');
});

test('moteur : une question facultative passée compte comme répondue', () => {
  const s = computeState(def, { q1: a('x'), q2: { value: null, skipped: true } });
  assert.equal(s.current, 'q3');
});

test('moteur : règles « obligatoire » et « facultative »', () => {
  const d: QuestionnaireDefinition = {
    questions: [
      { key: 'n', type: 'number', label: 'N', required: true },
      { key: 't', type: 'short_text', label: 'T', required: false, rules: [{ id: 'r', action: 'require', when: { mode: 'all', conditions: [{ source: 'answer', field: 'n', op: 'gt', value: 10 }] } }] },
    ],
  };
  assert.equal(computeState(d, { n: a(5) }).required.t, false);
  assert.equal(computeState(d, { n: a(50) }).required.t, true);
  assert.deepEqual(computeState(d, { n: a(50) }).missing, ['t']);
});

test('moteur : « passer à » saute les questions intermédiaires', () => {
  const d: QuestionnaireDefinition = {
    questions: [
      { key: 'a', type: 'yes_no', label: 'A', required: true, rules: [{ id: 'g', action: 'goto', target: 'c', when: { mode: 'all', conditions: [{ source: 'answer', field: 'a', op: 'is_true' }] } }] },
      { key: 'b', type: 'short_text', label: 'B', required: true },
      { key: 'c', type: 'short_text', label: 'C', required: true },
    ],
  };
  assert.deepEqual(computeState(d, { a: a(true) }).path, ['a', 'c']);
  assert.deepEqual(computeState(d, { a: a(false) }).path, ['a', 'b', 'c']);
});

test('moteur : conditions sur le contrat sélectionné', () => {
  const d: QuestionnaireDefinition = {
    questions: [{ key: 'z', type: 'short_text', label: 'Z', required: true, rules: [{ id: 'r', action: 'show', when: { mode: 'all', conditions: [{ source: 'contract', field: 'contractType', op: 'eq', value: 'T1' }] } }] }],
  };
  assert.deepEqual(computeState(d, {}, { contract: { contractType: 'T1' } }).path, ['z']);
  assert.deepEqual(computeState(d, {}, { contract: { contractType: 'T2' } }).path, []);
});

test('validation : types de réponse', () => {
  const q = (type: QuestionDef['type'], extra: Partial<QuestionDef> = {}): QuestionDef => ({ key: 'k', type, label: 'L', required: true, ...extra });
  assert.deepEqual(validateAnswer(q('amount'), '1 234,567'), { ok: true, value: 1234.57 });
  assert.equal(validateAnswer(q('amount'), '-5').ok, false);
  assert.deepEqual(validateAnswer(q('email'), ' Test@Exemple.FR '), { ok: true, value: 'test@exemple.fr' });
  assert.deepEqual(validateAnswer(q('phone'), '06 12 34 56 78'), { ok: true, value: '0612345678' });
  assert.equal(validateAnswer(q('date'), '2025-02-30').ok, false);
  assert.equal(validateAnswer(q('date', { validation: { maxDate: 'today' } }), '2030-01-01', {}, '2026-01-01').ok, false);
  assert.equal(validateAnswer(q('single_choice', { choices: [{ value: 'a', label: 'A' }] }), 'b').ok, false);
  assert.deepEqual(validateAnswer(q('multiple_choice', { choices: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }), ['a', 'a', 'b']), { ok: true, value: ['a', 'b'] });
  assert.equal(validateAnswer(q('address'), { line1: '', city: 'X' }).ok, false);
  assert.equal(validateAnswer(q('contract_select'), 'c1', { contracts: [{ id: 'c2', label: 'C2' }] }).ok, false);
  assert.equal(validateAnswer(q('image_upload', { upload: { maxFiles: 1 } }), ['f1', 'f2']).ok, false);
  assert.deepEqual(validateAnswer(q('short_text', { errorMessage: 'Message perso' }), ''), { ok: false, error: 'Message perso' });
});

test('affichage : réponses formatées', () => {
  const q: QuestionDef = { key: 'k', type: 'single_choice', label: 'L', required: true, choices: [{ value: 'a', label: 'Libellé A' }] };
  assert.equal(formatAnswer(q, a('a')), 'Libellé A');
  assert.equal(formatAnswer({ key: 'y', type: 'yes_no', label: 'Y', required: true }, a(false)), 'Non');
});

test('publication : contrôles de cohérence', () => {
  assert.deepEqual(checkDefinition(def), []);
  const bad: QuestionnaireDefinition = {
    questions: [
      { key: 'A b', type: 'single_choice', label: '', required: true },
      { key: 'c', type: 'short_text', label: 'C', required: true, rules: [{ id: 'r', action: 'show', when: { mode: 'all', conditions: [{ source: 'answer', field: 'zz', op: 'eq', value: 'x' }] } }] },
    ],
  };
  const errors = checkDefinition(bad);
  assert.ok(errors.some((e) => e.includes('identifiant invalide')));
  assert.ok(errors.some((e) => e.includes('libellé manquant')));
  assert.ok(errors.some((e) => e.includes('aucun choix')));
  assert.ok(errors.some((e) => e.includes('« zz »')));
  assert.ok(checkDefinition({ questions: [] }).length > 0);
});

test('chemins : lecture et écriture imbriquées', () => {
  assert.equal(getPath({ a: { b: [{ c: 3 }] } }, 'a.b.0.c'), 3);
  const o: Record<string, unknown> = {};
  setPath(o, 'x.y.0.z', 1);
  assert.deepEqual(o, { x: { y: [{ z: 1 }] } });
});

/* ───── Correspondances de champs ───── */

test('correspondances : charge utile et champs obligatoires manquants', () => {
  const { payload, missing } = buildPayload(
    [
      { source: 'answer', sourceField: 'q4', apiField: 'claim.date', dataType: 'date', format: 'DD/MM/YYYY', required: true },
      { source: 'answer', sourceField: 'q1', apiField: 'claim.kind', dataType: 'string', transform: { kind: 'map', map: { x: 'CODE_X' } }, required: false },
      { source: 'constant', sourceField: 'ABC', apiField: 'channel', dataType: 'string', required: false },
      { source: 'contract', sourceField: 'number', apiField: 'policy', dataType: 'string', required: true },
    ],
    { answers: { q4: a('2026-03-05'), q1: a('x') }, contract: null },
  );
  assert.deepEqual(payload, { claim: { date: '05/03/2026', kind: 'CODE_X' }, channel: 'ABC' });
  assert.deepEqual(missing, ['policy']);
});

test('correspondances : conversions de type', () => {
  assert.equal(castValue('12,5', 'number'), 12.5);
  assert.equal(castValue('true', 'boolean'), true);
  // Aucune interprétation devinée d'un texte libre.
  assert.equal(castValue('oui', 'boolean'), undefined);
  assert.equal(castValue('2026-01-02', 'date', 'YYYYMMDD'), '20260102');
});

/* ───── Fichiers ───── */

const PDF = Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

test('fichiers : le contenu réel prime sur l’extension', () => {
  assert.equal(sniffMime(PDF, 'x.pdf'), 'application/pdf');
  assert.equal(sniffMime(PNG, 'photo.jpg'), 'image/png');
  const rules = { allowedTypes: ['image/png'], maxBytes: 1024 };
  assert.equal(checkUpload(PDF, 'faux.png', rules).ok, false);
  const ok = checkUpload(PNG, '../../photo.png', rules);
  assert.ok(ok.ok && !ok.filename.includes('/'));
  assert.equal(checkUpload(PNG, 'p.png', { allowedTypes: [], maxBytes: 1024 }).ok, false);
  assert.equal(checkUpload(PNG, 'p.png', { allowedTypes: ['image/png'], maxBytes: 4 }).ok, false);
  assert.equal(checkUpload(PDF, 'x.pdf', { allowedTypes: ['application/pdf'], maxBytes: 1024, imagesOnly: true }).ok, false);
  assert.ok(safeFilename('Mon devis (final).PDF', 'pdf').endsWith('.pdf'));
});

test('fichiers : une question ne peut que restreindre les réglages généraux', () => {
  const r = effectiveRules({ allowedTypes: ['application/pdf', 'image/png'], maxSizeMb: 2, maxFilesPerQuestion: 5 }, { accept: ['image/png', 'image/webp'], maxSizeMb: 10, maxFiles: 50 }, true);
  assert.deepEqual(r.allowedTypes, ['image/png']);
  assert.equal(r.maxBytes, 2 * 1024 * 1024);
  assert.equal(r.maxFiles, 5);
});

/* ───── Réglages, droits, libellés ───── */

test('réglages : valeurs neutres par défaut (aucun format, aucune inscription libre, aucun droit)', () => {
  const s = parseEcSettings(undefined);
  assert.equal(s.selfSignup, false);
  assert.deepEqual(s.uploads.allowedTypes, []);
  assert.deepEqual(s.rolePermissions, { editor: [], sales: [] });
  assert.equal(s.validationText, '');
  assert.ok(s.uploads.maxSizeMb <= 4);
  assert.equal(parseEcSettings({ uploads: { maxSizeMb: 100 } }).uploads.maxSizeMb, 4);
});

test('droits : administrateur complet, autres rôles uniquement sur attribution', () => {
  assert.equal(canEc('admin', 'ec:partners', {}), true);
  assert.equal(canEc('editor', 'ec:read', {}), false);
  assert.equal(canEc('sales', 'ec:claims', { sales: ['ec:claims'] }), true);
});

test('statut affiché : jamais « reçue » sans confirmation du partenaire', () => {
  const base = { declarationState: 'validated', closedAt: null };
  for (const t of ['pending', 'sending', 'failed', 'uncertain', 'manual', 'none']) assert.ok(!/reçue/i.test(clientFacingState({ ...base, transmissionState: t })));
  assert.match(clientFacingState({ ...base, transmissionState: 'confirmed' }), /reçue/i);
  assert.equal(clientFacingState({ ...base, transmissionState: 'pending' }, 'Libellé cabinet'), 'Libellé cabinet');
});

test('références et modèles de notification', () => {
  assert.match(makeClaimReference(new Date('2026-05-04T10:00:00Z'), () => 0.5), /^SIN-2026-[A-Z0-9]{6}$/);
  assert.equal(renderTemplate('Dossier {reference} {inconnu}', { reference: 'S1' }), 'Dossier S1 ');
});

/* ───── Connecteurs ───── */

test('registre : aucun connecteur ne déclare de capacité sans configuration', () => {
  assert.deepEqual(
    CONNECTORS.map((c) => c.key),
    ['manual', 'generic-http', 'kobalt'],
  );
  const empty: PartnerRuntime = { id: 'p', name: 'P', connector: 'generic-http', environment: 'sandbox', env: envConfigSchema.parse({}), operations: {}, credentials: {} };
  for (const c of CONNECTORS) for (const op of OPERATION_KEYS) assert.equal(c.supports(empty, op), false, `${c.key}/${op}`);
  assert.equal(manualConnector.configurable, false);
  assert.ok(kobaltConnector.pending);
});

test('identifiants : chiffrés par portée, jamais en clair', () => {
  const prev = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET ??= 'secret-de-test-synthetique-'.padEnd(48, 'x');
  try {
    const enc = writeCredentials({ sandbox: { apiKey: 'cle-test' }, webhook: { secret: 's3cr3t' } });
    assert.ok(enc && !enc.includes('cle-test') && !enc.includes('s3cr3t'));
    assert.deepEqual(readCredentials(enc), { sandbox: { apiKey: 'cle-test' }, webhook: { secret: 's3cr3t' } });
    assert.equal(writeCredentials({}), null);
  } finally {
    if (prev === undefined) delete process.env.AUTH_SECRET;
  }
});

test('HTTP : classification des erreurs (doublon possible = à vérifier)', () => {
  assert.equal(classifyHttp(503, false), 'temporary');
  assert.equal(classifyHttp(429, false), 'temporary');
  assert.equal(classifyHttp(500, false), 'uncertain');
  assert.equal(classifyHttp(500, true), 'temporary');
  assert.equal(classifyHttp(400, false), 'permanent');
});

test('HTTP : extraction limitée aux champs configurés', () => {
  const op = operationConfigSchema.parse({ enabled: true, path: '/c', listPath: 'data', fields: { externalId: 'id', number: 'ref', secret: 'x' }, guaranteesPath: 'g', guaranteeFields: { label: 'n', ceiling: 'max' } });
  const out = normalizeResponse('list_contracts', op, { data: [{ id: 1, ref: 'R1', x: 'ignoré', g: [{ n: 'G1', max: '100' }, { max: '5' }] }] });
  assert.deepEqual(out, [{ externalId: 1, number: 'R1', guarantees: [{ label: 'G1', ceiling: '100', deductible: null }] }]);
});

function runtime(ops: Record<string, unknown>, extra: Partial<PartnerRuntime> = {}): PartnerRuntime {
  return {
    id: 'test-partner',
    name: 'Partenaire de test',
    connector: 'generic-http',
    environment: 'sandbox',
    // Adresse IP publique littérale : aucune résolution DNS ; `fetch` est simulé.
    env: envConfigSchema.parse({ baseUrl: 'https://8.8.8.8/api', auth: { type: 'api_key_header', headerName: 'X-Api-Key' } }),
    operations: Object.fromEntries(Object.entries(ops).map(([k, v]) => [k, operationConfigSchema.parse(v)])),
    credentials: { apiKey: 'cle-synthetique' },
    ...extra,
  };
}

test('HTTP : déclaration avec clé d’idempotence, en-tête d’authentification et réponse confirmée', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify({ result: { id: 'EXT-1', status: 'RECU' } }), { status: 201, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const rt = runtime({ submit_claim: { enabled: true, method: 'POST', path: '/claims', bodyMode: 'json', idempotencyHeader: 'Idempotency-Key', fields: { externalId: 'result.id', statusCode: 'result.status' } } });
  assert.equal(genericHttpConnector.supports(rt, 'submit_claim'), true);
  const res = await genericHttpConnector.execute({ fetchImpl, timeoutMs: 5000 }, rt, 'submit_claim', { vars: {}, body: { a: 1 }, idempotencyKey: 'idem-1' });
  assert.ok(res.ok);
  assert.deepEqual(res.data, { externalId: 'EXT-1', statusCode: 'RECU' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, 'https://8.8.8.8/api/claims');
  const h = new Headers(calls[0]!.init.headers);
  assert.equal(h.get('X-Api-Key'), 'cle-synthetique');
  assert.equal(h.get('Idempotency-Key'), 'idem-1');
  assert.equal(calls[0]!.init.body, JSON.stringify({ a: 1 }));
});

test('HTTP : erreur 500 sur une déclaration non idempotente = à vérifier (pas de relance automatique)', async () => {
  const fetchImpl = (async () => new Response('erreur', { status: 500 })) as typeof fetch;
  const rt = runtime({ submit_claim: { enabled: true, method: 'POST', path: '/claims', bodyMode: 'json' } });
  const res = await genericHttpConnector.execute({ fetchImpl, timeoutMs: 5000 }, rt, 'submit_claim', { vars: {}, body: {} });
  assert.equal(res.ok, false);
  assert.equal(!res.ok && res.kind, 'uncertain');
});

test('HTTP : variables de chemin encodées, hôte et schéma contrôlés', async () => {
  const urls: string[] = [];
  const fetchImpl = (async (url: string | URL) => {
    urls.push(String(url));
    return new Response(JSON.stringify({ s: 'OUVERT' }), { status: 200 });
  }) as typeof fetch;
  const rt = runtime({ get_claim: { enabled: true, method: 'GET', path: '/claims/{claim.externalId}', fields: { statusCode: 's' } } });
  const res = await genericHttpConnector.execute({ fetchImpl, timeoutMs: 5000 }, rt, 'get_claim', { vars: { 'claim.externalId': 'a/b c' } });
  assert.ok(res.ok);
  assert.equal(urls[0], 'https://8.8.8.8/api/claims/a%2Fb%20c');
  const missingVar = await genericHttpConnector.execute({ fetchImpl, timeoutMs: 5000 }, rt, 'get_claim', { vars: {} });
  assert.equal(!missingVar.ok && missingVar.kind, 'config');
  const http = runtime({ test: { enabled: true, path: '/ping' } }, { env: envConfigSchema.parse({ baseUrl: 'http://8.8.8.8' }) });
  const bad = await genericHttpConnector.execute({ fetchImpl, timeoutMs: 5000 }, http, 'test', { vars: {} });
  assert.equal(!bad.ok && bad.kind, 'config');
  const local = runtime({ test: { enabled: true, path: '/ping' } }, { env: envConfigSchema.parse({ baseUrl: 'https://127.0.0.1' }) });
  const priv = await genericHttpConnector.execute({ fetchImpl, timeoutMs: 5000 }, local, 'test', { vars: {} });
  assert.equal(!priv.ok && priv.kind, 'config');
  assert.equal(urls.length, 1);
});

test('HTTP : opération non activée = indisponible, sans appel', async () => {
  let called = false;
  const fetchImpl = (async () => {
    called = true;
    return new Response('{}');
  }) as typeof fetch;
  const rt = runtime({ submit_claim: { enabled: false, method: 'POST', path: '/claims' } });
  const res = await genericHttpConnector.execute({ fetchImpl, timeoutMs: 5000 }, rt, 'submit_claim', { vars: {} });
  assert.equal(!res.ok && res.kind, 'unsupported');
  assert.equal(called, false);
});
