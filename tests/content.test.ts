import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpolate } from '../src/lib/content/interpolate.ts';
import { isSafeHref, safeHref } from '../src/lib/security/safe-href.ts';
import { normalizeResult } from '../src/lib/company-lookup/recherche-entreprises.ts';

test('interpolation des paramètres, valeur manquante visible', () => {
  const values = { legal: { orias: '12345678', siren: '' } };
  assert.equal(interpolate('ORIAS {{legal.orias}}', values), 'ORIAS 12345678');
  assert.equal(interpolate('SIREN {{ legal.siren }}', values), 'SIREN [à compléter]');
  assert.equal(interpolate('{{inconnu.cle}}', values), '[à compléter]');
});

test('liens : seuls les schémas sûrs passent', () => {
  assert.equal(safeHref('/devis'), '/devis');
  assert.equal(safeHref('https://orias.fr'), 'https://orias.fr');
  assert.equal(safeHref('tel:+33100000000'), 'tel:+33100000000');
  assert.equal(safeHref('javascript:alert(1)'), '#');
  assert.equal(safeHref('//evil.example'), '#');
  assert.equal(isSafeHref(''), true);
  assert.equal(isSafeHref('data:text/html,x'), false);
});

test('annuaire des entreprises : normalisation et données non diffusibles masquées', () => {
  const c = normalizeResult({
    siren: '123456789',
    nom_raison_sociale: 'DUPONT BATIMENT',
    nature_juridique: '5499',
    activite_principale: '43.99C',
    date_creation: '2015-03-01',
    etat_administratif: 'A',
    siege: { adresse: '1 RUE X 75001 PARIS', code_postal: '75001', libelle_commune: 'PARIS', siret: '12345678900011' },
    dirigeants: [{ type_dirigeant: 'personne physique', nom: 'DUPONT', prenoms: 'JEAN PIERRE', qualite: 'Gérant' }],
  });
  assert.equal(c.name, 'DUPONT BATIMENT');
  assert.equal(c.legalForm, 'SARL');
  assert.equal(c.directorFirstName, 'Jean');
  assert.equal(c.directorLastName, 'Dupont');
  assert.equal(c.active, true);

  const hidden = normalizeResult({ siren: '123456789', nom_complet: '[NON-DIFFUSIBLE]', siege: { adresse: '[NON-DIFFUSIBLE]' } });
  assert.equal(hidden.name, '');
  assert.equal(hidden.address, '');
  assert.equal(hidden.legalForm, 'Autre');
});
