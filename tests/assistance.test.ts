/**
 * Tests de l'assistance (chatbot sans IA générative) : fonctions pures uniquement (aucun accès
 * réseau ni base), données synthétiques.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, buildIndex, buildSynonyms, containsPhrase, correctToken, buildVocabulary, decide, match, normalize, smallTalk, splitIntents, type Candidate, type MatchDoc } from '../src/lib/assistance/nlu.ts';
import { anonymize, renderAnswer, variablesIn, plain, STAFF_EMAIL_EXTRA_VARIABLES } from '../src/lib/assistance/text.ts';
import { advance, evaluateCondition, parseInput, requiresAuth, startState, validateDefinition, type ScenarioDefinition } from '../src/lib/assistance/scenario.ts';
import { selectAssignee, type AgentCandidate } from '../src/lib/assistance/assign.ts';
import { canChat, canTransition, computeBoost, isOpenAt, knowledgeUsable, audienceAllows, isSensitiveKind, parseChatSettings } from '../src/lib/assistance/config.ts';
import { safeAdminNext } from '../src/lib/auth/next-path.ts';
import { activeHref, ADMIN_MENU, resolveMenu } from '../src/lib/admin/menu.ts';

/* ───────────── Compréhension ───────────── */

const syn = buildSynonyms([
  { term: 'sinistre', equivalents: ['dégât', 'dégâts', 'dommage', 'dommages'] },
  { term: 'attestation', equivalents: ['certificat d’assurance'] },
  { term: 'décennale', equivalents: ['rcd', 'garantie décennale'] },
]);
const DOCS: MatchDoc[] = [
  { id: 'k1', intentKey: 'declarer_sinistre', label: 'Déclarer un sinistre', phrases: ['Comment déclarer un sinistre ?', 'Je veux déclarer un sinistre', 'j’ai eu un sinistre sur un chantier'], keywords: ['déclarer'] },
  { id: 'k2', intentKey: 'suivi_sinistre', label: 'Suivre un sinistre', phrases: ['Où en est mon sinistre ?', 'suivi de mon dossier de sinistre'], keywords: ['suivi'] },
  { id: 'k3', intentKey: 'attestation', label: 'Obtenir une attestation', phrases: ['Comment obtenir mon attestation d’assurance ?', 'télécharger mon attestation'], keywords: ['attestation'] },
  { id: 'k4', intentKey: 'decennale_definition', label: 'La garantie décennale', phrases: ['Qu’est-ce que la garantie décennale ?', 'à quoi sert la décennale'], keywords: [] },
];
const index = buildIndex(DOCS, syn);
const T = { direct: 85, clarify: 60, margin: 8, maxChoices: 3 };

test('normalisation : accents, apostrophes, casse et ponctuation', () => {
  assert.equal(normalize('  J’AI un Dégât  des eaux !! '), 'j ai un degat des eaux');
});

test('synonymes : « dégât » et « RCD » ramenés au terme de référence', () => {
  assert.ok(analyze('un dégât sur le chantier', syn).norm.includes('sinistre'));
  assert.ok(analyze('ma RCD', syn).norm.includes('decennale'));
});

test('correction orthographique bornée au vocabulaire de la base', () => {
  const vocab = buildVocabulary(['attestation', 'sinistre', 'déclarer']);
  assert.equal(correctToken('atestation', vocab), 'attestation');
  assert.equal(correctToken('chaussure', vocab), null);
});

test('question reformulée avec synonyme et faute : réponse directe sur la bonne intention', () => {
  const r = match('comment déclarer un dégât', index);
  const d = decide(r.candidates, T);
  assert.equal(r.candidates[0]?.doc.intentKey, 'declarer_sinistre');
  assert.equal(d.kind, 'answer');
  const r2 = match('je voudrais mon atestation', index);
  assert.equal(r2.candidates[0]?.doc.intentKey, 'attestation');
});

test('message sans rapport : jamais de réponse arbitraire', () => {
  const d = decide(match('quelle est la recette de la tarte aux pommes', index).candidates, T);
  assert.equal(d.kind, 'not_understood');
});

test('décision : clarification quand deux intentions sont proches', () => {
  const c = (id: string, score: number): Candidate => ({ doc: { id, intentKey: id, label: id, phrases: [], keywords: [] }, score, phrase: null });
  assert.equal(decide([c('a', 90), c('b', 86)], T).kind, 'clarify');
  assert.equal(decide([c('a', 90), c('b', 50)], T).kind, 'answer');
  assert.equal(decide([c('a', 70)], T).kind, 'clarify');
  assert.equal(decide([c('a', 59)], T).kind, 'not_understood');
  const many = decide([c('a', 80), c('b', 78), c('c', 75), c('d', 70)], T);
  assert.ok(many.kind === 'clarify' && many.candidates.length === 3);
});

test('filtre d’accès : une connaissance refusée n’est jamais proposée', () => {
  const r = match('comment déclarer un sinistre', index, 5, (d) => d.id !== 'k1');
  assert.ok(r.candidates.every((c) => c.doc.id !== 'k1'));
});

test('plusieurs intentions dans un même message', () => {
  const parts = splitIntents('Comment déclarer un sinistre ? Et où trouver mon attestation d’assurance ?');
  assert.equal(parts.length, 2);
  assert.deepEqual(splitIntents('bonjour'), ['bonjour']);
});

test('règles : demande de conseiller, réclamation, politesse', () => {
  assert.ok(containsPhrase('Je veux parler à un conseiller', ['conseiller']));
  assert.equal(containsPhrase('conseillère municipale', ['conseiller']), null);
  assert.equal(smallTalk('Merci beaucoup !'), 'thanks');
  assert.equal(smallTalk('oui'), 'yes');
  assert.equal(smallTalk('oui je veux déclarer un sinistre'), null);
});

/* ───────────── Textes ───────────── */

test('anonymisation des données personnelles avant réutilisation', () => {
  const out = anonymize('Je suis Jean Dupont, jean.dupont@example.org, 06 12 34 56 78, contrat ABC-123456, IBAN FR7630006000011234567890189', { names: ['Dupont', 'Jean'] });
  for (const leak of ['Dupont', 'jean.dupont', '06 12', '123456', 'FR76']) assert.ok(!out.includes(leak), `fuite : ${leak} dans « ${out} »`);
  assert.ok(out.includes('[E-MAIL]') && out.includes('[TÉLÉPHONE]'));
});

test('variables : liste fermée, inconnues signalées, données client exigent une connexion', () => {
  const v = variablesIn('Bonjour {{client.prenom}}, voir {{lien.devis}} et {{sql.requete}}');
  assert.deepEqual(v.unknown, ['sql.requete']);
  assert.equal(v.needsAuth, true);
  assert.equal(variablesIn('Appelez {{cabinet.telephone}}').needsAuth, false);
  assert.equal(renderAnswer('Bonjour {{client.prenom}} {{autre}}', { 'client.prenom': 'Alex' }), 'Bonjour Alex ');
  assert.equal(renderAnswer('{{contrat.numero}}', {}), 'non renseigné');
  // La référence de conversation n'est substituée que dans les e-mails des collaborateurs.
  assert.equal(renderAnswer('Demande {{conversation.reference}}', { 'conversation.reference': 'CV-1' }), 'Demande ');
  assert.equal(renderAnswer('Demande {{conversation.reference}}', { 'conversation.reference': 'CV-1' }, STAFF_EMAIL_EXTRA_VARIABLES), 'Demande CV-1');
  assert.equal(plain('a\u0000b<script>'), 'ab<script>');
});

/* ───────────── Scénarios ───────────── */

function def(raw: unknown): ScenarioDefinition {
  const v = validateDefinition(raw);
  assert.ok(v.ok, v.ok ? '' : v.errors.join(' | '));
  return v.def;
}
const DEF = def({
  steps: [
    { id: 'urgence', type: 'yesno', key: 'urgent', text: 'Est-ce urgent ?' },
    { id: 'tri', type: 'condition', rules: [{ var: 'urgent', op: 'eq', value: 'oui' }], then: 'transfert', else: 'date' },
    { id: 'date', type: 'date', key: 'date', text: 'Date du sinistre ?', constraint: 'past' },
    { id: 'montant', type: 'amount', key: 'montant', text: 'Montant estimé ?' },
    { id: 'recap', type: 'confirm', text: 'Le {{reponse.date}}, {{reponse.montant}} : confirmez-vous ?' },
    { id: 'fin', type: 'end', text: 'Merci.' },
    { id: 'transfert', type: 'handoff', reason: 'Urgence', priority: 'urgent', text: 'Je vous mets en relation.' },
  ],
});
const ctx = { today: '2026-06-15' };

test('scénario : validation des références et des clés', () => {
  const bad = validateDefinition({ steps: [{ id: 'a', type: 'text', next: 'inconnue' }] });
  assert.equal(bad.ok, false);
  assert.ok(!bad.ok && bad.errors.some((e) => e.includes('inconnue')) && bad.errors.some((e) => e.includes('clé')));
  assert.equal(validateDefinition({ steps: [{ id: 'a', type: 'service', service: 'sql.execute' }] }).ok, false);
});

test('scénario : parcours complet, saisies invalides redemandées, récapitulatif', () => {
  let r = advance(DEF, startState('s', 'v', 'Test', DEF, 't0'), { type: 'start' }, ctx, 't1');
  assert.equal(r.state.status, 'waiting_input');
  r = advance(DEF, r.state, { type: 'input', value: 'non' }, ctx, 't2');
  assert.equal(r.state.stepId, 'date');
  const future = advance(DEF, r.state, { type: 'input', value: '01/01/2030' }, ctx, 't3');
  assert.ok(future.error && future.state.stepId === 'date');
  r = advance(DEF, r.state, { type: 'input', value: '10/06/2026' }, ctx, 't3');
  r = advance(DEF, r.state, { type: 'input', value: '1 500,50' }, ctx, 't4');
  assert.equal(r.state.answers.montant, 1500.5);
  assert.ok(r.outputs.at(-1)!.text.includes('10/06/2026'));
  r = advance(DEF, r.state, { type: 'input', value: 'oui' }, ctx, 't5');
  assert.equal(r.state.status, 'done');
  assert.deepEqual(r.effect, { type: 'end' });
});

test('scénario : branche conditionnelle vers un transfert prioritaire', () => {
  let r = advance(DEF, startState('s', 'v', 'Test', DEF, 't0'), { type: 'start' }, ctx, 't1');
  r = advance(DEF, r.state, { type: 'input', value: 'oui' }, ctx, 't2');
  assert.equal(r.effect?.type, 'handoff');
  assert.ok(r.effect?.type === 'handoff' && r.effect.priority === 'urgent');
});

test('scénario : annulation et reprise sur la même étape', () => {
  const r = advance(DEF, startState('s', 'v', 'Test', DEF, 't0'), { type: 'start' }, ctx, 't1');
  const again = advance(DEF, r.state, { type: 'input', value: 'peut-être' }, ctx, 't2');
  assert.ok(again.error && again.state.stepId === 'urgence');
  assert.equal(advance(DEF, r.state, { type: 'cancel' }, ctx, 't3').state.status, 'cancelled');
});

test('scénario : contrats proposés uniquement depuis le contexte du client', () => {
  const d = def({ steps: [{ id: 'c', type: 'contract', key: 'contrat', text: 'Quel contrat ?' }, { id: 'f', type: 'end' }] });
  assert.equal(requiresAuth(d), true);
  const none = advance(d, startState('s', 'v', 'T', d, 't'), { type: 'start' }, { today: ctx.today, contracts: [] }, 't');
  assert.equal(none.effect?.type, 'handoff');
  const s = d.steps[0]!;
  assert.equal(parseInput(s, 'X-999', { today: ctx.today, contracts: [{ value: 'id1', label: 'Contrat A-1' }] }).ok, false);
  assert.equal(parseInput(s, '1', { today: ctx.today, contracts: [{ value: 'id1', label: 'Contrat A-1' }] }).ok, true);
  assert.equal(evaluateCondition({ match: 'any', rules: [{ var: 'x', op: 'gt', value: '10' }, { var: 'y', op: 'not_empty', value: '' }] }, { x: 5, y: 'a' }), true);
});

/* ───────────── Affectation, droits, réglages ───────────── */

const agent = (userId: string, over: Partial<AgentCandidate> = {}): AgentCandidate => ({ userId, name: userId, eligible: true, available: true, load: 0, maxActive: 0, specialties: [], lastAssignedAt: null, ...over });

test('affectation : référent, règle de catégorie, spécialité, charge, file d’attente', () => {
  const base = { category: 'Sinistres', referentId: null, preferReferent: true, rules: [] as { category: string; userIds: string[] }[] };
  assert.equal(selectAssignee([agent('a', { load: 3 }), agent('ref', { load: 5 })], { ...base, referentId: 'ref' })?.userId, 'ref');
  assert.equal(selectAssignee([agent('a'), agent('b', { load: 2 })], { ...base, rules: [{ category: 'sinistres', userIds: ['b'] }] })?.userId, 'b');
  assert.equal(selectAssignee([agent('a'), agent('s', { load: 1, specialties: ['Sinistres'] })], base)?.userId, 's');
  assert.equal(selectAssignee([agent('a', { load: 2 }), agent('b', { load: 1 })], { ...base, category: null })?.userId, 'b');
  assert.equal(selectAssignee([agent('a', { available: false }), agent('b', { maxActive: 2, load: 2 }), agent('c', { eligible: false })], base), null);
});

test('droits : administrateur toujours autorisé, autres rôles selon les réglages', () => {
  assert.equal(canChat('admin', 'chat:settings', {}), true);
  assert.equal(canChat('sales', 'chat:handle', {}), false);
  assert.equal(canChat('sales', 'chat:handle', { sales: ['chat:handle'] }), true);
});

test('transitions : un conseiller actif n’est jamais remplacé par le chatbot sans action explicite', () => {
  assert.equal(canTransition('human_active', 'bot_active'), true);
  assert.equal(canTransition('closed', 'bot_active'), false); // seul un collaborateur rouvre
  assert.equal(canTransition('closed', 'human_active'), true);
  assert.equal(canTransition('resolved', 'human_active'), true);
  assert.equal(canTransition('waiting_assignment', 'assigned'), true);
});

test('réglages par défaut : canaux désactivés, seuils 85 / 60, valeurs invalides remplacées', () => {
  const s = parseChatSettings({ thresholds: { direct: 'abc', clarify: 50 } });
  assert.deepEqual(s.channels, { public: false, client: false });
  assert.equal(s.thresholds.direct, 85);
  assert.equal(s.thresholds.clarify, 50);
  assert.ok(s.handoff.requestPhrases.length > 0);
});

test('horaires : ouverture selon le jour et l’heure du fuseau', () => {
  const hours = { timezone: 'Europe/Paris', week: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ open: d < 5, from: '09:00', to: '18:00' })) };
  assert.equal(isOpenAt(hours, new Date('2026-06-15T08:00:00Z')), true); // lundi 10 h à Paris
  assert.equal(isOpenAt(hours, new Date('2026-06-15T17:30:00Z')), false); // lundi 19 h 30
  assert.equal(isOpenAt(hours, new Date('2026-06-13T10:00:00Z')), false); // samedi
});

test('connaissances : publiées et valides uniquement, public respecté, nature sensible', () => {
  assert.equal(knowledgeUsable({ status: 'published' }, '2026-06-15'), true);
  assert.equal(knowledgeUsable({ status: 'pending' }, '2026-06-15'), false);
  assert.equal(knowledgeUsable({ status: 'published', validUntil: '2026-06-14' }, '2026-06-15'), false);
  assert.equal(knowledgeUsable({ status: 'published', validFrom: '2026-07-01' }, '2026-06-15'), false);
  assert.equal(audienceAllows('client', 'public'), false);
  assert.equal(isSensitiveKind('tariff'), true);
  assert.equal(isSensitiveKind('inconnu'), true);
});

test('apprentissage borné : aucun ajustement sous le minimum d’avis, plafonné ensuite', () => {
  assert.equal(computeBoost(3, 0, 5, 5), 0);
  assert.equal(computeBoost(100, 0, 5, 5), 5);
  assert.equal(computeBoost(0, 100, 5, 5), -5);
  assert.equal(computeBoost(5, 5, 5, 5), 0);
  assert.equal(computeBoost(10, 0, 5, 0), 0);
});

/* ───────────── Connexion et menu ───────────── */

test('redirection après connexion : uniquement un chemin interne de l’administration', () => {
  assert.equal(safeAdminNext('/admin/assistance/conversations/abc?vue=file'), '/admin/assistance/conversations/abc?vue=file');
  for (const bad of ['https://evil.example/admin', '//evil.example', '/admin/../../x', '/\\evil', '/admin/login', '/espace-client', null, 42]) {
    const r = safeAdminNext(bad);
    assert.equal(r, '/admin', `${String(bad)} → ${r}`);
  }
  assert.equal(safeAdminNext('/admin/../../x'), '/admin');
  assert.equal(safeAdminNext('/admin/%2e%2e/login'), '/admin');
});

test('menu : catégorie assistance filtrée par droit, pastilles et lien actif unique', () => {
  const none = resolveMenu(ADMIN_MENU, (p) => 'core' in p);
  assert.ok(!none.some((c) => c.id === 'assistance'));
  const all = resolveMenu(ADMIN_MENU, () => true, { 'chat-conversations': 4 });
  const cat = all.find((c) => c.id === 'assistance');
  assert.ok(cat);
  assert.equal(cat.links.find((l) => l.id === 'chat-conversations')?.badge, 4);
  assert.equal(activeHref(all, '/admin/assistance/conversations/123'), '/admin/assistance/conversations');
  assert.equal(activeHref(all, '/admin/assistance'), '/admin/assistance');
});
