# Finalisation d’un contrat et activation automatique de l’espace client

Ce document décrit le passage d’une demande au statut « Gagné », la création automatique de l’accès client, et le menu de l’administration.

## 1. Menu de l’administration

- **Configuration centralisée** dans `src/lib/admin/menu.ts` (`ADMIN_MENU`). Chaque catégorie, lien ou sous-lien (`children`) y porte :
  - son identifiant, son libellé, son icône et son ordre ;
  - le droit requis, au choix : `{ core }` (rôles du back-office), `{ veille }` (module de veille) ou `{ ec }` (espace client).
- **Droits vérifiés côté serveur.** Le layout `src/app/admin/(panel)/layout.tsx` résout les droits avant d’envoyer le menu au navigateur : un lien non autorisé n’est jamais transmis. Chaque page garde en plus ses propres contrôles.
- **Accordéon** (`src/components/admin/AdminNav.tsx`) :
  - chaque section s’ouvre ou se ferme indépendamment, avec l’icône **+** ou **−** et l’attribut `aria-expanded` ;
  - la section de la page consultée s’ouvre automatiquement ;
  - le lien actif est mis en évidence ;
  - la zone du menu défile verticalement.
- **Mémorisation.** L’état ouvert ou fermé est conservé dans le cookie non sensible `admin_nav_open`, valable un an et limité à `/admin`. Le serveur le lit pour afficher le bon état dès le premier rendu, y compris d’une connexion à l’autre.
- **Contenu inchangé.** Les 17 liens existants sont conservés avec leurs libellés et leurs droits. Seul changement : « Espace client » et « Veille et prospection » sont rangés dans « Suivi ».

## 2. « Gagné » uniquement depuis la finalisation

Le statut « Gagné » ne s’applique plus depuis le sélecteur de statut : le serveur le refuse. Il s’applique depuis la carte **« Finaliser le contrat »** de la fiche demande.

**Droits requis** : `leads:write`, plus `ec:clients` et `ec:contracts`.

**Conditions vérifiées côté serveur** (fonction `missingFinalization`) :

- Dossier complet, documents obligatoires reçus, contrat signé par le client, accord du grossiste ou de l’assureur. Ce sont quatre cases, chacune horodatée dans `leads.finalization`.
- Toutes les pièces suivies dans `lead_documents` doivent être reçues.
- Références définitives : numéro de contrat, assureur ou fournisseur (texte libre : Cobalt, Orus ou tout autre), date d’effet.
- Client : e-mail valide, prénom et nom. Entreprise : raison sociale.

**Partenaire facultatif.** Le partenaire est choisi parmi les partenaires existants. Aucun partenaire n’est créé automatiquement.

**Pièces jointes facultatives.** Le contrat et l’attestation sont enregistrés dans les documents client, visibles par le client.

## 3. Ce que fait la finalisation (`src/lib/espace-client/onboarding.ts`)

Tout se passe dans une seule transaction, après verrouillage de la demande (`select … for update`) :

1. **Entreprise assurée.** Retrouvée par son SIREN, sinon créée.
2. **Compte client.**
   - **Aucun compte avec cet e-mail** : création d’un compte actif avec un mot de passe temporaire. Seul son hash est conservé, avec un changement obligatoire et une date d’expiration.
   - **Compte existant dont l’identité concorde** (même SIREN déjà rattaché, ou même prénom et nom) : le contrat est rattaché. Il n’y a ni nouveau compte, ni nouveau mot de passe. Le client reçoit un e-mail de confirmation de souscription.
   - **Compte existant dont l’identité ne concorde pas** : aucune fusion n’est faite sur la seule adresse e-mail. Le contrat est créé sans être rattaché, avec le statut « Identité à vérifier ». Le cabinet confirme (rattachement et e-mail) ou refuse depuis la fiche demande.
3. **Contrat** : créé avec le statut « Validé par l’assureur » et lié à la demande. Son historique est écrit.
4. **Demande** : passée à « Gagné », avec un événement d’historique (sans mot de passe).
5. **Trace de finalisation** : une ligne dans `client_onboardings`, unique par demande.

Après la transaction : enregistrement des fichiers, journal de l’espace client (`ec_logs`), puis envoi de l’e-mail.

### Idempotence

Un double clic, une nouvelle tentative ou un appel concurrent ne peuvent rien dupliquer :

- Unicité en base de `client_onboardings.lead_id` et de `contracts.lead_id` : un seul contrat et une seule finalisation par demande.
- Verrou sur la demande : un second appel concurrent répond « déjà finalisée ».
- Chaque e-mail est « réservé » de façon atomique (`pending → sending`) : un seul envoi par finalisation.
- Une relance n’est possible qu’après un échec, ou si l’envoi d’e-mails n’était pas configuré.

### Échec d’envoi

Le contrat et le compte sont conservés. Le statut de l’e-mail (`failed` ou `not_configured`) est affiché sur la demande et sur la fiche client. Le bouton « Renvoyer l’e-mail » génère un **nouveau** mot de passe temporaire, car l’ancien n’est jamais relu, et rend l’ancien inutilisable.

## 4. Mot de passe temporaire et première connexion

**Génération et durée de validité**

- 16 caractères tirés au sort avec `crypto.randomInt`, sans caractères ambigus, au format `XXXX-XXXX-XXXX-XXXX`.
- Validité réglable dans *Espace client → Paramètres → Comptes créés à la finalisation d’un contrat* : 72 h par défaut, de 1 à 720 h.

**Confidentialité**

- Le mot de passe n’est jamais écrit dans un journal, un historique, une notification ni dans le back-office.
- Il n’apparaît que dans l’e-mail envoyé au client.

**Première connexion**

- Le client est redirigé vers `/espace-client/premiere-connexion`.
- Tant que le mot de passe n’est pas changé, `getCurrentClient()` renvoie `null` : toutes les pages, actions et routes de fichiers de l’espace client sont bloquées côté serveur.
- Le nouveau mot de passe doit compter au moins 12 caractères et être différent du mot de passe temporaire.
- Le consentement est requis. Les autres sessions sont fermées et une notification « Votre compte est activé » est créée.

**Mot de passe temporaire expiré**

- La connexion est refusée, avec un renvoi vers « Mot de passe oublié » (lien à usage unique valable 1 h).
- Le cabinet peut aussi utiliser « Renvoyer une invitation sécurisée » ou « Réinitialiser l’accès ».

**Pas de second système d’authentification.** Le flux réutilise les comptes, sessions et jetons existants de l’espace client.

## 5. E-mails

**Modèles.** Ils sont modifiables dans *Espace client → Notifications → E-mails de compte* :

- `account_welcome` : objet « Bienvenue – Votre contrat d’assurance et votre espace client » ;
- `account_reset` ;
- `contract_added`.

Les variables indispensables sont contrôlées à l’enregistrement (`{url}`, `{email}`, `{mot_de_passe}` pour la bienvenue).

**Contenu.** Chaque e-mail comporte :

- une version texte et une version HTML aux couleurs du site, avec le bouton « Accéder à mon espace client » ;
- le nom commercial, le logo et les coordonnées tirés des paramètres du site.

**URL de l’espace client.** Elle n’est pas écrite en dur. Ordre de priorité : `NEXT_PUBLIC_SITE_URL`, puis `VERCEL_PROJECT_PRODUCTION_URL`, puis `VERCEL_URL`, suivi de `/espace-client`.

**Envoi.** Il passe par le service existant (Resend) : `RESEND_API_KEY` et `NOTIFY_FROM_EMAIL`.

## 6. Suivi par le cabinet (fiche client)

**Carte « Accès à l’espace client »** :

- statut du compte et date de création ;
- e-mail de bienvenue : statut, date et erreur éventuelle ;
- changement du mot de passe ;
- première et dernière connexion ;
- contrats et fournisseurs d’assurance.

**Actions** :

- « Renvoyer une invitation sécurisée », tant que le client n’a pas choisi son mot de passe ;
- « Réinitialiser l’accès ». Si l’envoi échoue, l’ancien accès est rétabli. Si l’envoi d’e-mails n’est pas configuré, rien n’est modifié.
- « Suspendre » et « Réactiver », qui existaient déjà.

Aucune personne du cabinet ne peut voir le mot de passe d’un client.

## 7. Migration

`drizzle/0004_espace_client_activation.sql` est purement additive :

- nouvelle table `client_onboardings` ;
- nouvelles colonnes sur `client_accounts`, `leads` (`finalization`) et `contracts` (`lead_id`, unique s’il est renseigné).

Elle est appliquée automatiquement en production au déploiement (`scripts/deploy-db.ts`). Aucune donnée existante n’est modifiée.

## 8. Vérifications effectuées

**Contrôles automatiques**

- `npm run typecheck` et `npm run build` : OK.
- `npm test` : 65 tests OK, dont 8 nouveaux dans `tests/activation.test.ts` (conditions, mot de passe, identité, modèles, statut, menu).
- Le projet n’a pas de configuration ESLint : aucun lint n’a été lancé.

**Scénario de bout en bout** sur une base PostgreSQL locale de test, avec des données fictives et l’API d’e-mail interceptée. Points vérifiés :

- conditions manquantes : refus ;
- double clic simultané : un seul compte, un seul contrat, un seul e-mail ;
- nouvelle tentative : sans effet ;
- client existant : rattachement sans changer le mot de passe, e-mail de confirmation ;
- identité non concordante : pas de rattachement, puis confirmation du cabinet, et une confirmation répétée reste sans effet ;
- échec d’envoi, puis relance : nouveau mot de passe valide, ancien inutilisable ;
- réinitialisation en échec : ancien accès conservé ;
- aucun mot de passe en clair en base.

**Dans le navigateur**

- connexion avec le mot de passe temporaire ;
- redirection forcée, et pages de l’espace bloquées ;
- refus de réutiliser le mot de passe temporaire ;
- choix du mot de passe, puis accès au tableau de bord avec les contrats ;
- refus de l’ancien mot de passe temporaire ;
- côté administration : menu en accordéon mémorisé, refus de « Gagné » manuel, carte de suivi sur la fiche client.

## 9. Limites connues

- **E-mails non configurés en production.** `RESEND_API_KEY` et `NOTIFY_FROM_EMAIL` ne sont pas définis. Une finalisation crée bien le compte et le contrat, mais l’e-mail reste « non configuré ». Comme le mot de passe temporaire n’est pas conservé, il faudra utiliser « Renvoyer l’e-mail » une fois l’envoi configuré.
- **URL du site.** `NEXT_PUBLIC_SITE_URL` n’est pas définie en production : l’URL de production Vercel est utilisée. Définir la variable pour le domaine définitif.
- **Partenaires.** Aucun connecteur Cobalt ni Orus n’existe en base. L’assureur se saisit en texte libre et le partenaire reste facultatif. L’accord de l’assureur est déclaré par le cabinet : il n’est pas reçu par une API ni par un webhook.
- **Pièces de la demande.** `lead_documents` n’a pas d’interface de gestion. La condition « pièces reçues » ne bloque que si des pièces y sont suivies ; la case « Documents obligatoires reçus » reste toujours exigée.
