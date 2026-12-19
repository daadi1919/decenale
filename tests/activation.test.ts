/**
 * Tests de la finalisation d'une demande gagnée, de l'activation de l'espace client et du
 * menu de l'administration : fonctions pures (aucun accès réseau ni base), données synthétiques.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  accountStateLabel,
  ACCOUNT_EMAILS,
  FINALIZATION_CHECKS,
  formatValidity,
  generateTempPassword,
  identityMatches,
  missingFinalization,
  missingRequiredVariables,
  type FinalizationInput,
} from '../src/lib/espace-client/activation.ts';
import { parseEcSettings } from '../src/lib/espace-client/config.ts';
import { activeCategoryId, ADMIN_MENU, isActiveHref, menuPermissions, parseOpenCookie, resolveMenu, type MenuCategory } from '../src/lib/admin/menu.ts';

const complete: FinalizationInput = {
  checks: { complete: true, documents: true, signed: true, partnerAccepted: true },
  contractNumber: 'CT-0001',
  insurerName: 'Assureur Exemple',
  effectiveDate: '2027-01-01',
  clientEmail: 'client@exemple.test',
  clientFirstName: 'Camille',
  clientLastName: 'Martin',
  companyName: 'Exemple BTP',
};

test('« Gagné » exige toutes les conditions et les références définitives', () => {
  assert.deepEqual(missingFinalization(complete), []);
  for (const c of FINALIZATION_CHECKS) {
    const m = missingFinalization({ ...complete, checks: { ...complete.checks, [c.key]: false } });
    assert.deepEqual(m, [c.label]);
  }
  assert.ok(missingFinalization({ ...complete, contractNumber: '  ' }).includes('Numéro définitif du contrat'));
  assert.ok(missingFinalization({ ...complete, insurerName: '' }).includes('Assureur ou fournisseur du contrat'));
  assert.ok(missingFinalization({ ...complete, effectiveDate: null }).includes('Date d’effet du contrat'));
  assert.ok(missingFinalization({ ...complete, clientEmail: 'pas-une-adresse' }).includes('Adresse e-mail du client'));
  // Pièces suivies sur la demande : toutes doivent être reçues.
  assert.deepEqual(missingFinalization(complete, [{ kind: 'Kbis', status: 'received' }]), []);
  assert.deepEqual(missingFinalization(complete, [{ kind: 'Kbis', status: 'requested' }]), ['Pièces non reçues : Kbis']);
});

test('mot de passe temporaire : aléatoire, robuste, sans caractère ambigu', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) {
    const p = generateTempPassword();
    assert.match(p, /^[A-HJ-NP-Za-km-z2-9]{4}(-[A-HJ-NP-Za-km-z2-9]{4}){3}$/);
    assert.doesNotMatch(p, /[0O1lI]/);
    seen.add(p);
  }
  assert.equal(seen.size, 500);
});

test('compte existant : l’adresse e-mail seule ne suffit pas à rattacher', () => {
  const acc = { firstName: 'Camille', lastName: 'Martin', companySirens: ['123456789'] };
  assert.equal(identityMatches(acc, { firstName: 'Autre', lastName: 'Personne', siren: null }), false);
  assert.equal(identityMatches(acc, { firstName: 'Autre', lastName: 'Personne', siren: '987654321' }), false);
  assert.equal(identityMatches(acc, { firstName: 'Autre', lastName: 'Personne', siren: '123456789' }), true);
  assert.equal(identityMatches(acc, { firstName: 'CAMILLE', lastName: 'Martin ', siren: null }), true);
  assert.equal(identityMatches({ firstName: 'Élodie', lastName: 'Lefèvre', companySirens: [] }, { firstName: 'elodie', lastName: 'LEFEVRE', siren: null }), true);
  assert.equal(identityMatches({ firstName: null, lastName: null, companySirens: [] }, { firstName: '', lastName: '', siren: null }), false);
});

test('modèles d’e-mails : variables indispensables et texte par défaut conforme', () => {
  const welcome = ACCOUNT_EMAILS.find((e) => e.event === 'account_welcome')!;
  assert.equal(welcome.subject, 'Bienvenue – Votre contrat d’assurance et votre espace client');
  assert.deepEqual(missingRequiredVariables('account_welcome', welcome.body), []);
  assert.deepEqual(missingRequiredVariables('account_welcome', 'Bonjour {prenom}'), ['{url}', '{email}', '{mot_de_passe}']);
  for (const e of ACCOUNT_EMAILS) assert.deepEqual(missingRequiredVariables(e.event, e.body), []);
  assert.equal(formatValidity(72), '3 jours');
  assert.equal(formatValidity(24), '24 heures');
  assert.equal(formatValidity(36), '36 heures');
});

test('validité du mot de passe temporaire : configurable, 72 h par défaut, bornée', () => {
  assert.equal(parseEcSettings({}).account.tempPasswordHours, 72);
  assert.equal(parseEcSettings({ account: { tempPasswordHours: '48' } }).account.tempPasswordHours, 48);
  assert.equal(parseEcSettings({ account: { tempPasswordHours: 0 } }).account.tempPasswordHours, 72);
});

test('statut du compte affiché au cabinet', () => {
  const now = new Date('2027-01-10T10:00:00Z');
  const base = { status: 'active', mustChangePassword: false, tempPasswordExpiresAt: null, firstLoginAt: null };
  assert.equal(accountStateLabel(base, now).label, 'Actif');
  assert.equal(accountStateLabel({ ...base, mustChangePassword: true, tempPasswordExpiresAt: new Date('2027-01-11T10:00:00Z') }, now).label, 'Invitation envoyée, première connexion en attente');
  assert.equal(accountStateLabel({ ...base, mustChangePassword: true, tempPasswordExpiresAt: new Date('2027-01-09T10:00:00Z') }, now).label, 'Mot de passe temporaire expiré');
  assert.equal(accountStateLabel({ ...base, status: 'suspended' }, now).label, 'Suspendu');
});

test('menu : droits appliqués, ordre respecté, catégories vides retirées', () => {
  const editor = resolveMenu(ADMIN_MENU, (p) => 'core' in p && (p.core === 'content:write' || p.core === 'media:write'));
  assert.deepEqual(
    editor.map((c) => c.id),
    ['suivi', 'contenus', 'site'],
  );
  assert.deepEqual(
    editor[0]!.links.map((l) => l.id),
    ['dashboard'],
  );
  assert.ok(!editor.flatMap((c) => c.links).some((l) => l.id === 'utilisateurs' || l.id === 'veille' || l.id === 'espace-client'));
  const all = resolveMenu(ADMIN_MENU, () => true);
  assert.deepEqual(
    all[0]!.links.map((l) => l.label),
    ['Tableau de bord', 'Demandes', 'Espace client', 'Veille et prospection'],
  );
  // Tous les liens existants sont conservés (15 liens du back-office + 2 modules), plus les catégories
  // Assistance (10 liens) et Emailing & Prospection (9 liens).
  assert.equal(all.filter((c) => c.id !== 'assistance' && c.id !== 'emailing').flatMap((c) => c.links).length, 17);
  assert.equal(all.find((c) => c.id === 'assistance')?.links.length, 10);
  assert.equal(all.find((c) => c.id === 'emailing')?.links.length, 9);
  const custom: MenuCategory[] = [
    { id: 'b', label: 'B', order: 2, links: [{ id: 'x', href: '/admin/x', label: 'X', order: 1, permission: { core: 'users:manage' } }] },
    { id: 'a', label: 'A', order: 1, links: [{ id: 'y', href: '/admin/y', label: 'Y', order: 1, children: [{ id: 'z', href: '/admin/y/z', label: 'Z', order: 1, permission: { ec: 'ec:logs' } }] }] },
  ];
  const r = resolveMenu(custom, (p) => 'ec' in p);
  assert.deepEqual(
    r.map((c) => c.id),
    ['a'],
  );
  assert.equal(r[0]!.links[0]!.children[0]!.id, 'z');
  assert.equal(menuPermissions(custom).length, 2);
});

test('menu : lien actif et catégorie ouverte automatiquement', () => {
  const all = resolveMenu(ADMIN_MENU, () => true);
  assert.equal(isActiveHref('/admin', '/admin'), true);
  assert.equal(isActiveHref('/admin/demandes', '/admin'), false);
  assert.equal(isActiveHref('/admin/pages/123', '/admin/pages'), true);
  assert.equal(isActiveHref('/admin/pagesx', '/admin/pages'), false);
  assert.equal(activeCategoryId(all, '/admin/guides/abc'), 'contenus');
  assert.equal(activeCategoryId(all, '/admin/veille/campagnes'), 'suivi');
  assert.equal(activeCategoryId(all, '/admin/compte'), null);
  assert.deepEqual(parseOpenCookie('suivi|contenus|<script>'), ['suivi', 'contenus']);
  assert.equal(parseOpenCookie(undefined), null);
  assert.deepEqual(parseOpenCookie(''), []);
});
