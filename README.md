# M. Décennale : site de courtage décennale et RC Pro BTP

Site Next.js d’un courtier en assurance décennale et RC professionnelle pour les artisans du bâtiment. Il est conçu pour transformer les visites en **demandes de devis qualifiées**. Tout le contenu se gère depuis un back-office `/admin`.

> Le site recueille des **demandes d’étude**. Il n’affiche aucun tarif, n’annonce aucune souscription immédiate et ne présente aucun partenaire assureur. Ces éléments ne pourront être ajoutés qu’une fois les intégrations et les accords réels en place.

## Sommaire

1. [Fonctionnalités](#fonctionnalités)
2. [Stack](#stack)
3. [Installation locale](#installation-locale)
4. [Variables d’environnement](#variables-denvironnement)
5. [Déploiement sur Vercel](#déploiement-sur-vercel)
6. [Architecture](#architecture)
7. [Administration et rôles](#administration-et-rôles)
8. [Veille et prospection](#veille-et-prospection)
9. [Espace client et sinistres](#espace-client-et-sinistres)
10. [Sécurité et RGPD](#sécurité-et-rgpd)
11. [À compléter avant la mise en ligne](#à-compléter-avant-la-mise-en-ligne)
12. [Évolutions prévues](#évolutions-prévues)

## Fonctionnalités

**Site public** (rendu serveur, mis en cache et revalidé à chaque modification dans l’administration) :
- accueil, pages Décennale et RC Pro, pages par métier, guides, FAQ, à propos, contact ;
- pages réglementaires : mentions légales, informations réglementaires du courtier, réclamations, confidentialité, cookies ;
- formulaire de devis en étapes, inspiré de la maquette :
  - le SIREN pré-remplit l’entreprise via l’annuaire public `recherche-entreprises.api.gouv.fr` ;
  - la demande est enregistrée dès l’étape de contact ;
  - les précisions suivantes restent facultatives ;
- formulaire « Être rappelé » (fenêtre ouverte depuis l’en-tête et la barre mobile) et formulaire de contact ;
- SEO :
  - métadonnées par page ;
  - `sitemap.xml` et `robots.txt` ;
  - données structurées Schema.org (organisation, fil d’Ariane, FAQ, service, article) ;
  - redirections 301/302 administrables ;
- bandeau de consentement. GA4 ou Plausible ne se chargent qu’après accord.

**Back-office `/admin`** :
- tableau de bord avec une liste de contrôle avant mise en ligne ;
- demandes : filtres, fiche détaillée, statuts, notes, historique, export CSV, anonymisation ;
- éditeur par blocs (16 types de sections) pour les pages, offres, métiers et guides ;
- FAQ, témoignages, médias (Vercel Blob), menus, redirections ;
- formulaires : étapes et champs entièrement paramétrables ;
- paramètres : identité, coordonnées, mentions légales, SEO, mesure d’audience, devis, RGPD ;
- utilisateurs et rôles.

## Stack

| Besoin | Choix |
| --- | --- |
| Framework | Next.js 16 (App Router, Turbopack), React 19, TypeScript |
| Style | Tailwind CSS 4 (palette, polices Nunito/Figtree et mascotte de la maquette v11) |
| Base de données | PostgreSQL (Neon ou autre via la Marketplace Vercel), Drizzle ORM, client `postgres` |
| Validation | Zod, côté serveur (et côté client pour le confort de saisie) |
| Médias | Vercel Blob |
| E-mails | API Resend (facultatif) |
| Tests | `node:test` via `tsx` |

## Installation locale

Prérequis : Node.js 24 (LTS, comme en production) et un PostgreSQL accessible.

```bash
npm install
cp .env.example .env        # puis renseigner les valeurs
createdb decenale_dev       # ou toute base PostgreSQL
npm run db:migrate          # crée les tables
npm run db:seed             # contenus initiaux et premier administrateur
npm run dev                 # http://localhost:3000, administration sur /admin
```

Autres commandes :

| Commande | Rôle |
| --- | --- |
| `npm test` | tests unitaires : SIREN, validation des formulaires, liens sûrs, annuaire |
| `npm run typecheck` | génère les types de routes puis lance `tsc` |
| `npm run build` | build de production |
| `npm run db:generate` | crée une migration après une modification de `src/lib/db/schema.ts` |
| `npm run admin:create -- email@exemple.fr "Nom"` | crée ou réinitialise un administrateur (mot de passe lu dans `ADMIN_PASSWORD`) |
| `npm run db:studio` | explorateur de base Drizzle |

Le seed est **idempotent**. Il n’écrase jamais un contenu existant et ne crée l’administrateur que si aucun utilisateur n’existe.

## Variables d’environnement

Voir `.env.example`, qui est commenté. Résumé :

| Variable | Obligatoire | Rôle |
| --- | --- | --- |
| `DATABASE_URL` | oui | chaîne PostgreSQL (version poolée sur Vercel) |
| `AUTH_SECRET` | oui | au moins 32 caractères aléatoires (`openssl rand -base64 48`) ; sert à hacher les IP |
| `NEXT_PUBLIC_SITE_URL` | oui en production | URL canonique, utilisée pour le SEO et dans les e-mails |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | au premier déploiement | compte créé par le seed (12 caractères minimum) |
| `BLOB_READ_WRITE_TOKEN` | pour les médias | ajouté automatiquement quand on relie un Blob Store au projet |
| `CRON_SECRET` | recommandé | protège la tâche quotidienne de purge RGPD et les déclencheurs de la veille (`/api/veille/tick`) et de l’espace client (`/api/espace-client/tick`) |
| `BLOB_PRIVATE_READ_WRITE_TOKEN` | facultatif | Blob Store **privé** pour les fichiers de l’espace client ; sans lui, ils sont stockés en base |
| `PREVIEW_DATABASE_ISOLATED` | non | `1` uniquement sur une Preview reliée à une base distincte : autorise les migrations en préversion |
| `RESEND_API_KEY`, `NOTIFY_FROM_EMAIL` | facultatif | alertes e-mail à chaque nouvelle demande |

## Déploiement sur Vercel

1. Importer le dépôt GitHub dans Vercel. Le framework Next.js est détecté.
2. **Base de données** : ajouter Neon (ou un autre Postgres) depuis la Marketplace Vercel. `DATABASE_URL` est alors injectée. Prévoir une base, ou une branche Neon, distincte pour les déploiements de prévisualisation.
3. **Médias** : onglet *Storage*, créer un Blob Store et le relier au projet. Cela ajoute `BLOB_READ_WRITE_TOKEN`. Le système de fichiers de Vercel n’est jamais utilisé pour stocker des données.
4. Ajouter `AUTH_SECRET`, `NEXT_PUBLIC_SITE_URL`, `CRON_SECRET`, `ADMIN_EMAIL` et `ADMIN_PASSWORD`. Ajouter aussi les variables Resend si besoin.
5. Déployer. `vercel.json` lance `npm run vercel-build` (`scripts/deploy-db.ts` puis `next build`). En **production** seulement, les migrations en attente sont appliquées (jamais de suppression) puis le seed, qui n’ajoute que ce qui manque : un redéploiement ne réinitialise aucune donnée. Les préversions ne modifient pas le schéma. Pour des préversions qui écrivent dans une base séparée, connecter une branche Neon dédiée à l’environnement *Preview*.
   Les migrations utilisent `DATABASE_URL_UNPOOLED` (connexion directe Neon) si elle existe, le site utilise `DATABASE_URL` (poolée).
6. Le cron défini dans `vercel.json` appelle `/api/cron/retention` chaque nuit à 3 h 30 (UTC). Vercel envoie `CRON_SECRET` dans l’en-tête `Authorization`. Les Cron Jobs restent pris en charge, mais Vercel recommande désormais *Vercel Schedules* pour les nouvelles tâches planifiées : la migration se fera sans changer la route.
7. Après le premier déploiement :
   - se connecter à `/admin` et changer le mot de passe dans *Mon compte* ;
   - retirer `ADMIN_PASSWORD` des variables d’environnement ;
   - compléter la liste du tableau de bord ;
   - **activer l’indexation** dans *Paramètres, Référencement*. Elle est désactivée par défaut, et `robots.txt` bloque les moteurs tant que le site n’est pas prêt.

## Architecture

```
src/
  app/
    (site)/            pages publiques : accueil, [...slug] CMS, assurance/, metiers/, guides/
    admin/             connexion, back-office (panel), export CSV
    api/forms/         réception des formulaires (+ /complement pour les étapes facultatives)
    api/company-lookup proxy serveur vers l’annuaire des entreprises
    api/cron/retention purge RGPD
    sitemap.ts, robots.ts
  components/
    site/              en-tête, pied de page, blocs de sections, consentement, mascotte
    forms/             QuoteForm (formulaire dynamique), QuoteLink
    admin/             éditeur générique (SchemaEditor), sections, médias, formulaires d’action
  lib/
    db/                schéma Drizzle et client
    content/           requêtes mises en cache (tag « content ») et interpolation {{groupe.cle}}
    blocks/            registre des types de sections (champs d’édition et valeurs par défaut)
    forms/             types de champs, validation Zod partagée, SIREN/SIRET
    leads/             création, complément, statuts, notifications, rétention
    admin/             registre générique des contenus et actions serveur
    auth/              mots de passe scrypt, sessions en base, permissions par rôle
    security/          limitation de débit, contrôle d’origine, liens sûrs, hachage des IP
    company-lookup/    interface CompanyLookupProvider et implémentation annuaire public
    brokerage/         interfaces prêtes pour le routage vers des partenaires
    settings/          schémas des paramètres administrables
  proxy.ts             redirige /admin vers la connexion si aucune session n’existe
drizzle/               migrations SQL
scripts/               migrate, seed (contenus initiaux), create-admin
tests/                 tests unitaires
```

Principes :
- **Aucun contenu commercial codé en dur.**
  - Les textes, pages, métiers, offres, FAQ, menus, formulaires et mentions sont en base.
  - Les mentions légales reprennent les paramètres via des variables `{{legal.orias}}`, etc.
  - Une valeur manquante apparaît « [à compléter] » sur le site.
- **Cache** : les lectures publiques passent par `unstable_cache` avec le tag `content`. Chaque enregistrement dans l’administration l’invalide (`updateTag`), et la mise à jour est immédiate.
- **Formulaires administrables** :
  - chaque demande conserve une copie de la définition du formulaire (`formSnapshot`) et le texte de consentement affiché ;
  - les champs rattachés (`mapTo`) alimentent des colonnes indexées : entreprise, SIREN, contact, métier, etc.

## Administration et rôles

| Rôle | Droits |
| --- | --- |
| Administrateur | tout, dont paramètres, formulaires, utilisateurs, suppression de demandes |
| Rédacteur | pages, offres, métiers, guides, FAQ, témoignages, médias, menus, redirections |
| Commercial | demandes : consultation, statuts, notes, export |

Les droits sont vérifiés **côté serveur** dans chaque page et chaque action, pas seulement dans le menu.

Statuts d’une demande : nouvelle, contactée, en qualification, pièces attendues, transmise à un partenaire, proposition envoyée, gagnée, perdue, spam.

## Veille et prospection

Le module `/admin/veille` détecte de nouvelles entreprises et des événements (créations, cessions, changements de dirigeant…) depuis l’API Sirene de l’INSEE, le RNE de l’INPI, le BODACC et l’API Recherche d’entreprises.
- Il qualifie les entreprises, recherche leurs coordonnées professionnelles publiées et crée des opportunités.
- Il transfère ces opportunités dans les demandes sous l’origine **sortant**, distincte des demandes entrantes, sans consentement fictif et sans notification.
- Aucune configuration métier n’est prédéfinie.
- Les droits des rôles éditeur et commercial s’accordent depuis ses paramètres.

Documentation complète : [docs/veille-prospection.md](docs/veille-prospection.md). Worker externe facultatif : `npm run veille:worker`.

## Espace client et sinistres

`/espace-client` donne aux assurés un accès à leurs contrats, attestations et documents, ainsi qu’une déclaration de sinistre guidée par des questionnaires configurables, et des échanges avec le cabinet. Le back-office `/admin/espace-client` gère les clients, les contrats, les sinistres, les questionnaires, les partenaires et leurs API (connecteur HTTP configurable ; Kobalt en attente de documentation), les notifications et les journaux.

- Aucun partenaire, endpoint, questionnaire ou statut n’est créé par défaut.
- Une transmission n’est présentée comme reçue qu’après l’accusé du partenaire.

Documentation complète : [docs/espace-client.md](docs/espace-client.md).

## Sécurité et RGPD

- Mots de passe hachés en scrypt.
- Sessions en base, avec un cookie `httpOnly` et `SameSite=Lax`. Les sessions sont révoquées quand un rôle ou un mot de passe change.
- Limitation de débit stockée en base : connexion, formulaires, recherche SIREN.
- Formulaires :
  - champ piège anti-robots, délai minimal de saisie, contrôle de l’origine ;
  - validation Zod côté serveur ;
  - corps de requête limité.
- IP conservées uniquement sous forme de hachage (HMAC).
- En-têtes de sécurité : HSTS, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, CSP `frame-ancestors`. L’administration est marquée `noindex`.
- Export CSV protégé contre l’injection de formules.
- Rétention (paramétrable dans *Paramètres, Données personnelles*) :
  - les demandes non gagnées sont anonymisées après N mois d’inactivité (36 par défaut) ;
  - le spam est supprimé après 30 jours.
- Droits des personnes : anonymisation ou suppression d’une demande depuis sa fiche.
- Consentement : la mention d’information affichée est enregistrée avec chaque demande.

## À compléter avant la mise en ligne

Ces éléments ne sont **pas inventés** par le site. Ils doivent être fournis par le cabinet. Le tableau de bord les liste.

- **Identité et mentions légales** : dénomination, forme, capital, SIREN, RCS, adresse, directeur de publication, hébergeur.
- **Informations réglementaires du courtier** :
  - numéro ORIAS et catégorie ;
  - assurance de responsabilité civile professionnelle et garantie financière ;
  - mode d’exercice (analyse du marché, ou travail avec un nombre limité d’assureurs, à nommer) ;
  - liens capitalistiques ;
  - procédure de réclamation, médiateur.
- **Engagements repris de la maquette, à valider** : « Attestation sous 2 heures », « Cas compliqués : on regarde », « À garanties égales ». Ils sont modifiables dans *Pages, Accueil*. À conserver seulement s’ils correspondent à une pratique réelle et vérifiable.
- **Page « À propos »** : présentation réelle du cabinet et de l’équipe.
- **Témoignages** : le module refuse de publier un témoignage sans source, date de vérification et consentement écrit. Aucun n’est fourni.
- **Contenus juridiques** : les textes de base (articles 1792 et suivants du Code civil, L241-1 et L243-3 du Code des assurances, délais de réclamation de la recommandation ACPR 2022-R-01) sont à faire relire par le responsable conformité.
- **Coordonnées** (téléphone, e-mail, horaires) et **destinataires des alertes** (*Paramètres, Demandes de devis*).

Fournisseurs externes à configurer :

| Fonction | Fournisseur | Sans configuration |
| --- | --- | --- |
| Base de données | Neon ou autre Postgres | le site ne démarre pas |
| Médias | Vercel Blob | le téléversement est désactivé, avec un message dans l’administration |
| Alertes e-mail | Resend (domaine expéditeur vérifié) | les demandes restent visibles dans l’administration |
| Mesure d’audience | GA4 ou Plausible (*Paramètres, Mesure d’audience*) | aucun script ni bandeau |
| Recherche SIREN | annuaire public (sans clé) | désactivable ; la saisie reste manuelle |

## Évolutions prévues

L’architecture prévoit les tables et interfaces suivantes, sans interface d’administration pour l’instant :

- `partners` et `src/lib/brokerage/` : partenaires, règles d’éligibilité et routage des demandes (`LeadRouter`). **Aucun partenaire ni critère d’acceptation n’est saisi.**
- `lead_documents` : pièces justificatives, à stocker en Blob privé.
- `assignedToId` sur les demandes : attribution à un commercial.
- `CompanyLookupProvider` : remplacement possible par l’API SIRENE de l’INSEE (clé requise).
- Notifications : branchement d’un CRM ou de webhooks dans `src/lib/leads/notify.ts`.
- Tableaux de bord : conversion par source et par métier. Les UTM sont déjà enregistrés avec chaque demande.

## Maquette de référence

Le dossier `M Decennale test v11/` contient la maquette d’origine. Il est conservé **sans modification** comme référence visuelle et fonctionnelle.
