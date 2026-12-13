import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatSiren, isValidSiren, isValidSiret, isValidSirenOrSiret } from '../src/lib/forms/siren.ts';
import { checkFormDefinition, flattenErrors, stepsSchema } from '../src/lib/forms/validation.ts';
import { captureStepIndex, type FormStep } from '../src/lib/forms/types.ts';

test('SIREN / SIRET : clé de Luhn', () => {
  assert.equal(isValidSiren('552081317'), true);
  assert.equal(isValidSiren('552 081 317'), true);
  assert.equal(isValidSiren('552081318'), false);
  assert.equal(isValidSiren('12345'), false);
  assert.equal(isValidSiret('55208131766522'), true);
  assert.equal(isValidSiret('55208131766523'), false);
  assert.equal(isValidSirenOrSiret('552081317'), true);
  assert.equal(formatSiren('552081317'), '552 081 317');
});

const steps: FormStep[] = [
  {
    id: 'entreprise',
    title: 'Entreprise',
    legend: 'Votre entreprise',
    fields: [
      { key: 'siren', label: 'SIREN', type: 'siren', allowNone: true, mapTo: 'siren' },
      { key: 'primaryTrade', label: 'Métier', type: 'trade', required: true, mapTo: 'primaryTrade' },
    ],
  },
  {
    id: 'contact',
    title: 'Contact',
    legend: 'Vos coordonnées',
    fields: [
      { key: 'phone', label: 'Téléphone', type: 'tel', required: true, mapTo: 'phone' },
      { key: 'email', label: 'E-mail', type: 'email', required: true, mapTo: 'email' },
      { key: 'consent', label: 'J’accepte', type: 'consent' },
    ],
  },
  {
    id: 'precisions',
    title: 'Précisions',
    legend: 'Précisions',
    fields: [
      { key: 'turnover', label: 'CA', type: 'money', min: 0 },
      { key: 'insured', label: 'Assuré ?', type: 'radio', options: ['Oui', 'Non'] },
    ],
  },
];
const ctx = { trades: ['Maçon', 'Couvreur'], products: ['Décennale'] };

test('étape de capture = étape du consentement', () => {
  assert.equal(captureStepIndex(steps), 1);
});

test('validation serveur : valeurs correctes acceptées', () => {
  const r = stepsSchema(steps.slice(0, 2), ctx).safeParse({ siren: '', primaryTrade: 'Maçon', phone: '06 12 34 56 78', email: 'a@b.fr', consent: true });
  assert.equal(r.success, true, r.success ? '' : JSON.stringify(flattenErrors(r.error)));
});

test('validation serveur : erreurs par champ', () => {
  const r = stepsSchema(steps.slice(0, 2), ctx).safeParse({ siren: '123', primaryTrade: 'Astronaute', phone: '12', email: 'x', consent: false });
  assert.equal(r.success, false);
  const errors = flattenErrors(r.error!);
  for (const k of ['siren', 'primaryTrade', 'phone', 'email', 'consent']) assert.ok(errors[k], `erreur attendue sur ${k}`);
});

test('validation serveur : option hors liste refusée', () => {
  const r = stepsSchema([steps[2]!], ctx).safeParse({ insured: 'Peut-être' });
  assert.equal(r.success, false);
  assert.equal(stepsSchema([steps[2]!], ctx).safeParse({}).success, true);
});

test('contrôle de cohérence d’un formulaire administré', () => {
  assert.deepEqual(checkFormDefinition(steps), []);
  const broken: FormStep[] = [{ id: 'a', title: 'A', legend: 'A', fields: [{ key: 'x', label: 'X', type: 'select' }, { key: 'x', label: 'Y', type: 'text' }] }];
  const problems = checkFormDefinition(broken);
  assert.ok(problems.some((p) => p.includes('double')));
  assert.ok(problems.some((p) => p.includes('option')));
  assert.ok(problems.some((p) => p.includes('consentement')));
  assert.ok(problems.some((p) => p.includes('téléphone')));
});
