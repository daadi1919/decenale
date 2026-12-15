# Mise en production — Assistance (chatbot sans IA et prise en charge humaine)

Procédure à suivre **uniquement après autorisation explicite** de mise en production.
Branche : `feature/chatbot-assistance`. Migration concernée : `drizzle/0005_assistance_chatbot.sql`.

> **Point essentiel** : sur Vercel, la commande de build `npm run vercel-build` exécute
> `scripts/deploy-db.ts`, qui **applique automatiquement les migrations en attente en production**
> (jamais en préversion, sauf `PREVIEW_DATABASE_ISOLATED=1`). Fusionner dans `main` puis déployer
> applique donc la migration 0005 sur la base de production. La sauvegarde (étape 1) doit être faite
> **avant** la fusion.

## 0. Ce que fait la migration 0005

Strictement additive. Elle ne supprime, ne renomme et ne modifie aucune donnée existante.

- 4 types énumérés : `chat_author`, `chat_knowledge_status`, `chat_priority`, `chat_state`.
- 15 tables `chat_*` :
  - `chat_agents`, `chat_assignments`, `chat_conversations`, `chat_messages` ;
  - `chat_email_templates`, `chat_emails`, `chat_events` ;
  - `chat_intents`, `chat_knowledge`, `chat_knowledge_revisions` ;
  - `chat_proposals`, `chat_scenarios`, `chat_scenario_versions`, `chat_synonyms`, `chat_unresolved`.
- Une colonne facultative `client_accounts.referent_user_id` (uuid, `ON DELETE SET NULL` vers `users`). Seule modification d'une table existante.

Les deux canaux (site public et espace client) sont **désactivés par défaut**. Sans action dans
« Assistance › Paramètres », aucun visiteur ni client ne voit le chatbot après le déploiement.

## 1. Sauvegarde de la base avant migration

À faire juste avant la fusion. Conserver le fichier hors du dépôt Git.

```bash
# Outils clients PostgreSQL de version ≥ à celle du serveur.
# DATABASE_URL de production lue depuis le gestionnaire de secrets, jamais copiée dans un fichier suivi.
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges \
  --file="sauvegarde-avant-0005-$(date +%Y%m%d-%H%M).dump"

# Contrôle : le fichier doit lister les tables existantes (leads, client_accounts, contracts…)
pg_restore --list sauvegarde-avant-0005-*.dump | head
```

Alternative équivalente : instantané ou branche de restauration chez l'hébergeur PostgreSQL. Si
l'hébergeur le permet, noter l'heure exacte pour une restauration à un instant donné.

Avant de continuer, vérifier :

- [ ] le fichier de sauvegarde existe ;
- [ ] `pg_restore --list` fonctionne ;
- [ ] l'heure de la sauvegarde est notée.

## 2. Application de la migration 0005

**Voie normale (automatique)** : fusion de `feature/chatbot-assistance` dans `main`, puis
déploiement de production. Le build exécute `tsx scripts/migrate.ts` (journal Drizzle) puis
`tsx scripts/seed.ts`. Le seed n'insère que ce qui manque et ne touche pas l'assistance.

**Voie manuelle (si l'on préfère migrer avant de déployer)** :

```bash
DATABASE_URL="…production…" npm run db:migrate   # équivaut à tsx scripts/migrate.ts
```

Contrôle après migration, en SQL :

```sql
select count(*) from information_schema.tables where table_name like 'chat\_%';          -- 15
select column_name from information_schema.columns
 where table_name = 'client_accounts' and column_name = 'referent_user_id';               -- 1 ligne
select hash, created_at from drizzle.__drizzle_migrations order by created_at desc limit 1; -- created_at = 1797339371286
```

En cas d'échec en cours de build, le déploiement n'est pas promu et l'ancienne version reste en
ligne. Lire le journal de build, corriger, puis redéployer : les instructions déjà appliquées ne
sont pas rejouées.

## 3. Procédure de retour arrière

### Niveau 1 — Retour applicatif (recommandé, sans perte)

1. Désactiver les deux canaux dans « Assistance › Paramètres ». Le chatbot disparaît immédiatement du site et de l'espace client.
2. Si nécessaire, revenir au déploiement précédent dans Vercel (« Instant Rollback »).

Le schéma 0005 étant additif, l'ancienne version de l'application fonctionne avec les tables
supplémentaires présentes. **Laisser les tables en place** : rien d'autre n'est requis.

### Niveau 2 — Retrait du schéma (uniquement si décidé explicitement)

Ce niveau supprime définitivement les conversations, messages, connaissances et journaux de
l'assistance. Avant de l'exécuter :

1. exporter ces tables : `pg_dump --table='chat_*' --format=custom …` ;
2. obtenir l'accord écrit du responsable ;
3. avoir déjà fait le retour applicatif (niveau 1).

```sql
begin;
alter table client_accounts drop constraint if exists client_accounts_referent_user_id_users_id_fk;
alter table client_accounts drop column if exists referent_user_id;
drop table if exists
  chat_assignments, chat_emails, chat_events, chat_messages, chat_proposals,
  chat_knowledge_revisions, chat_scenario_versions, chat_unresolved, chat_conversations,
  chat_knowledge, chat_intents, chat_scenarios, chat_synonyms, chat_email_templates, chat_agents
  cascade;
drop type if exists chat_author, chat_knowledge_status, chat_priority, chat_state;
-- Retire l'entrée du journal pour qu'un futur déploiement puisse réappliquer 0005.
delete from drizzle.__drizzle_migrations where created_at = 1797339371286;
delete from settings where key = 'assistance';
delete from rate_limits where key like 'chat-%';
commit;
```

### Niveau 3 — Restauration complète

À réserver à un incident sur les données existantes, ce que la migration additive ne devrait pas
provoquer. Restaurer la sauvegarde de l'étape 1 :

```bash
pg_restore --clean --if-exists -d "$DATABASE_URL" …dump
```

Les données écrites après la sauvegarde sont perdues (leads, sinistres, etc.).
Il faut donc préférer les niveaux 1 et 2.

## 4. Variables d'environnement (production)

| Variable | Rôle | Obligatoire | Remarque |
|---|---|---|---|
| `DATABASE_URL` | Base PostgreSQL | déjà définie | inchangée |
| `AUTH_SECRET` | Sessions et empreintes (IP, jetons visiteurs) | déjà définie | ≥ 32 caractères ; ne pas la changer, sinon les sessions et empreintes sont invalidées |
| `NEXT_PUBLIC_SITE_URL` | Liens absolus des e-mails (vers l'administration uniquement) | déjà définie | URL du site de production |
| `CRON_SECRET` | Authentifie la tâche `/api/assistance/tick` | **oui** | chaîne aléatoire ≥ 16 caractères ; Vercel l'envoie en `Authorization: Bearer` |
| `RESEND_API_KEY` | Envoi des e-mails (conseillers et clients) | non | sans clé, rien ne part et l'interface affiche « Non envoyé (service non configuré) » |
| `NOTIFY_FROM_EMAIL` | Expéditeur des e-mails | avec la précédente | domaine vérifié chez le fournisseur d'envoi |

Aucune nouvelle variable propre à l'assistance. Aucun service payant n'est requis. Aucune clé
n'est exposée au navigateur : seule `NEXT_PUBLIC_SITE_URL` est publique.

## 5. Tâche planifiée

Déjà déclarée dans `vercel.json`, aux côtés des tâches existantes :

```json
"assistance-tick": { "schedule": "*/15 * * * *", "path": "/api/assistance/tick", "requestMethod": "GET" }
```

- La tâche traite :
  - les relances de transferts non pris en charge (escalade une seule fois par transfert) ;
  - la clôture des conversations inactives selon les paramètres ;
  - la purge selon la durée de conservation.
- La route renvoie 401 sans `CRON_SECRET` valide.
- Le plan Hobby impose une fenêtre de 15 minutes : la cadence `*/15` est compatible.
- Contrôle manuel après déploiement :
  ```bash
  curl -H "Authorization: Bearer $CRON_SECRET" https://<domaine>/api/assistance/tick   # → {"ok":true,…}
  ```
  Puis vérifier l'exécution dans Vercel › Schedules.

## 6. Activation progressive des deux canaux

| Étape | Action | Critère pour passer à la suivante |
|---|---|---|
| J0 | Déploiement avec les deux canaux **désactivés**. Importer le pack de démarrage (en attente), relire puis publier les connaissances validées. Publier les scénarios. Renseigner l'équipe (disponibilités, référents) et les horaires. | Liste de contrôle « Vue d'ensemble » verte. |
| J0 | Tester avec « Connaissances › Tester » (sans créer de conversation). | Questions types correctement reconnues. |
| J1 | Activer le canal **espace client** seulement. Prévenir l'équipe. | 1 à 2 semaines sans incident ; transferts pris en charge ; taux de « non compris » suivi dans « Apprentissage ». |
| J+15 | Activer le canal **site public**. Surveiller « Journal » (`notification_rate_limited`, pics de créations). | Volume et qualité stables. |
| Continu | Traiter chaque semaine les propositions d'apprentissage et les questions non résolues. | — |

Désactiver un canal le retire immédiatement, sans redéploiement ni perte de données.

## 7. Liste de validation après déploiement

Sur la production, avec un compte conseiller et un compte client réels du cabinet. **Aucun compte
fictif ne doit être créé en production.**

Non-régression :

- [ ] Accueil, `/devis`, `/contact`, `/faq` : 200. Un lead de test via le formulaire est reçu dans « Demandes », puis supprimé.
- [ ] Administration : « Demandes », « Veille » (campagnes), « Espace client » (clients, contrats, sinistres) s'ouvrent normalement.
- [ ] Espace client : connexion, contrats, sinistres, notifications.

Migration et configuration :

- [ ] 15 tables `chat_*` présentes, colonne `referent_user_id` présente (requêtes de l'étape 2).
- [ ] `/api/assistance/tick` : 401 sans secret, `{"ok":true}` avec.
- [ ] Canaux désactivés : aucun bouton d'assistance sur le site ni dans l'espace client.

Après activation du canal espace client :

- [ ] Le client ouvre « Assistance ». Une question sur ses contrats renvoie **ses** contrats uniquement.
- [ ] « Parler à un conseiller » : le conseiller voit la conversation dans la boîte de réception.
  - Si l'envoi est configuré, l'e-mail interne a pour objet « [Assistance client] Intervention humaine requise – Conversation #… ».
  - Il ne contient aucune donnée sensible et seulement un lien vers l'administration.
- [ ] Prise en charge et réponse : le client la voit dans la même conversation et reçoit la notification ; le chatbot reste silencieux.
- [ ] E-mail avec modèle : la trace apparaît dans « E-mails envoyés » avec un statut fidèle (« accepté par le service d'envoi », jamais « délivré »).
- [ ] Réaffecter, rendre la main à l'assistant, marquer résolue, clôturer puis rouvrir. Chaque action figure dans l'historique.
- [ ] Un second client ne voit pas cette conversation : GET direct sur son identifiant → 404.

Après activation du canal public :

- [ ] Widget fermé par défaut. Question simple traitée. Aucun score de confiance visible.
- [ ] Requête POST depuis une autre origine → 403.
- [ ] Affichage mobile correct (panneau au-dessus du bouton, pas de défilement horizontal).

## 8. Configuration à effectuer lorsque le domaine définitif sera disponible

Tant que le projet tourne sur le domaine temporaire Vercel, aucun e-mail n'est envoyé, et c'est
normal :

- les transferts vers un conseiller fonctionnent ;
- les demandes apparaissent dans « Assistance › Conversations », avec le compteur du menu (file d'attente et conversations affectées) ;
- l'historique de chaque conversation indique « E-mail interne non envoyé (service non configuré) » ;
- aucune erreur n'est affichée au client et aucune conversation n'est perdue.

En attendant, les conseillers consultent régulièrement le back-office : sans e-mail, ils ne
reçoivent pas d'alerte.

**Aucune modification de code n'est nécessaire.** Il suffit de modifier la configuration, puis de redéployer.

1. **Domaine** : Vercel › Projet › Settings › Domains : ajouter le domaine et créer les enregistrements DNS indiqués.
2. **Adresse du site** : définir `NEXT_PUBLIC_SITE_URL=https://<domaine>` (Production).
   - Les liens des e-mails (vers l'administration) l'utilisent ; sans elle, c'est le domaine de production Vercel.
   - Le préfixe `NEXT_PUBLIC_` est figé au build : il faut redéployer.
3. **Messagerie professionnelle et envoi** :
   - vérifier le domaine chez le fournisseur d'envoi : Resend, déjà intégré, avec les enregistrements DNS SPF et DKIM qu'il fournit ;
   - créer une clé d'API ;
   - définir en Production `RESEND_API_KEY` (type « sensible ») et `NOTIFY_FROM_EMAIL` (par ex. `M. Décennale <assistance@<domaine>>`) ;
   - redéployer.
   Ces variables servent aussi aux autres modules qui envoient déjà des e-mails (leads, espace client).
4. **Back-office** :
   - « Assistance › Équipe et affectation » : adresse de chaque collaborateur et option « reçoit les e-mails » ;
   - « Paramètres » : adresses de repli et d'escalade ;
   - « Modèles » : signature.
5. **Contrôle** :
   - déclencher une demande de conseiller : l'historique doit indiquer « E-mail interne envoyé » ;
   - envoyer un e-mail depuis une conversation : statut « accepté par le service d'envoi ».
6. `CRON_SECRET` est déjà défini en production : rien à faire.
