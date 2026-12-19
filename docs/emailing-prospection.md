# Module « Emailing & Prospection »

Rubrique de premier niveau du back-office (`/admin/emailing`). Elle sert à gérer des contacts, des listes, des importations, des modèles et des campagnes d'e-mails envoyés **progressivement**, dans le respect des quotas du fournisseur. Le module utilise la même base PostgreSQL, la même authentification et les mêmes composants d'administration que le reste de l'application.

## Principes

- **Aucun envoi sans validation humaine.** Une campagne n'envoie rien tant qu'elle n'a pas été activée. Avant l'activation, la personne doit cocher le récapitulatif (destinataires, version du modèle, expéditeur) et confirmer le consentement. Un import n'envoie jamais rien.
- **Module désactivé par défaut.** Sans l'interrupteur « Module activé » de la configuration, le moteur ne fait rien.
- **Pas de prospection à froid.** Avec Resend comme avec la simulation, seuls les contacts au statut « consentement explicite », avec un justificatif, peuvent recevoir un e-mail. Resend interdit les listes achetées, collectées ou extraites. Les contacts issus de la veille ou importés sans preuve restent dans le module, mais ne reçoivent rien.
- **Exclusion définitive.** Une adresse désinscrite, en rejet définitif, en plainte ou en opposition est ajoutée à la liste d'exclusion. Aucun import ni aucune campagne ne la réactive. Seul un retrait manuel justifié la retire (10 caractères minimum, avec une confirmation supplémentaire pour une plainte).
- **Aucune variable non résolue.** Si une variable n'a ni valeur ni valeur de remplacement, l'e-mail n'est pas envoyé. Le message passe en échec avec son motif.
- **Pied de page légal automatique.** Chaque e-mail contient le nom et l'adresse légale de l'expéditeur, un lien de désinscription et les en-têtes `List-Unsubscribe` / `List-Unsubscribe-Post` (désinscription en un clic).

## Rubriques

| Rubrique | Rôle | Droit |
| --- | --- | --- |
| Tableau de bord | Quotas du jour et du mois, campagnes en cours, erreurs à traiter, traitement manuel | `mail:read` |
| Contacts | Liste filtrable, sélection multiple, affectation aux listes, exclusion, suppression, export CSV/Excel, doublons et fusion | `mail:contacts` (export : `mail:export`) |
| Listes de contacts | Listes manuelles ou dynamiques (critères recalculés à chaque usage) | `mail:contacts` |
| Importations | Assistant CSV/XLS/XLSX : fichier, feuille, ligne d'en-tête, correspondance des colonnes, doublons (ignorer, compléter, mettre à jour), liste cible, consentement, rapport | `mail:contacts` |
| Campagnes | Brouillon, récapitulatif, activation, programmation, pause, reprise, annulation, archivage, duplication, résultats | `mail:campaigns` (activation et pause : `mail:send`) |
| Modèles d'e-mails | Éditeur visuel, variables, aperçu ordinateur et mobile, envoi de test vers une adresse autorisée, versions | `mail:templates` |
| Historique des envois | Tous les messages, avec statut, tentatives et erreurs ; résolution des messages « à vérifier » | `mail:read` |
| Liste d'exclusion | Ajout et retrait justifié | `mail:suppressions` |
| Configuration | Module, fournisseurs, quotas, plage horaire, informations légales, valeurs de remplacement, champs personnalisés, droits par rôle | `mail:settings` (clés API : administrateurs seulement) |

L'administrateur a tous les droits. Les rôles `editor` et `sales` n'ont aucun droit tant qu'un administrateur ne leur en accorde pas dans **Configuration → Droits par rôle**.

Les fiches **entreprise de la veille** et **demande** affichent une carte « E-mails de prospection » en lecture seule (droit `mail:read`) lorsqu'un contact y est rattaché.

## Moteur d'envoi

- **File persistante.** À l'activation, chaque destinataire autorisé reçoit une ligne `mail_messages` en statut `pending`. Les contacts communs à plusieurs listes ne reçoivent qu'un seul message.
- **Tick.** `GET /api/emailing/tick`, protégé par `Authorization: Bearer $CRON_SECRET`. Il est planifié toutes les 15 minutes dans `vercel.json` (`schedules.emailing-tick`) et peut aussi être déclenché depuis le tableau de bord. Chaque tick traite une tranche dans la limite de temps de la fonction.
- **Quotas.**
  - Plafond quotidien et mensuel configurables (100 par jour et 3 000 par mois par défaut, comme le forfait gratuit de Resend).
  - Ils ne dépassent jamais le plafond déclaré du fournisseur.
  - Une réserve est gardée pour les autres envois.
  - Les e-mails de test comptent dans le quota.
  - La réservation est atomique en base, de sorte que deux ticks simultanés ne peuvent pas dépasser le quota.
- **Fuseaux horaires.** Le jour métier, la plage horaire et les jours d'envoi suivent `Europe/Paris`. Les compteurs du fournisseur suivent son propre fuseau (UTC pour Resend).
- **Répartition progressive** (option). Les envois sont étalés sur la plage horaire au lieu de partir tous au début.
- **Priorité.** Les campagnes de priorité haute partent en premier. À priorité égale, la plus ancienne passe avant.
- **Idempotence.** Chaque message porte une clé d'idempotence transmise au fournisseur. Un message verrouillé mais abandonné (redémarrage, délai dépassé) est repris sans double envoi.
- **Tentatives.** Les erreurs temporaires sont retentées dans la limite configurée. Une acceptation incertaine (délai de réponse dépassé après l'envoi) passe en `uncertain` et n'est **jamais** renvoyée automatiquement : un humain la marque « accepté », « échec » ou « à renvoyer » depuis l'historique.
- **« Accepté » n'est pas « distribué ».** La distribution, les rejets, les plaintes, et éventuellement les ouvertures et les clics (désactivés par défaut), arrivent par webhook.

### Webhook Resend

1. Dans Resend, déclarer l'URL affichée dans la configuration, c'est-à-dire `https://<site>/api/emailing/webhooks/resend`, avec les événements `email.*`.
2. Coller le secret de signature (`whsec_…`) dans la configuration. La signature Svix est vérifiée, et les événements en double sont ignorés.
3. Les rejets définitifs et les plaintes ajoutent automatiquement l'adresse à la liste d'exclusion.

### Hors Vercel

N'importe quel planificateur peut appeler `GET /api/emailing/tick` avec l'en-tête `Authorization: Bearer $CRON_SECRET` (cron système, worker, GitHub Actions…). Le moteur tolère les appels concurrents.

## Sécurité des clés

- `EMAILING_ENCRYPTION_KEY` est la clé maîtresse : 32 octets, en base64 ou en hexadécimal. Elle se définit **uniquement** dans les variables d'environnement, jamais dans le dépôt ni dans la base. Pour la générer : `openssl rand -base64 32`.
- La clé API et le secret de webhook sont chiffrés en AES-256-GCM dans `mail_providers`. Ils ne sont jamais renvoyés au navigateur : seul un indice masqué (`re_…abcd`) est affiché. Ils ne sont jamais écrits dans les journaux.
- Seuls les administrateurs peuvent les définir, les remplacer ou les supprimer.
- Changer la clé maîtresse rend les secrets enregistrés illisibles : il faut alors les ressaisir.

## Mise en service (à faire par un administrateur)

1. Définir `EMAILING_ENCRYPTION_KEY` dans l'environnement de production. `CRON_SECRET` existe déjà.
2. Appliquer la migration `drizzle/0006_emailing_prospection.sql`. Elle est appliquée automatiquement par `vercel-build` en production : **la fusion dans `main` migre donc la base de production**.
3. Dans **Configuration** : renseigner le nom et l'adresse légale, les adresses de test autorisées, la clé API Resend, le domaine vérifié, l'expéditeur et le secret de webhook. Tester la connexion, puis activer le fournisseur.
4. Faire un essai complet avec le fournisseur **Simulation** (aucun envoi réel), puis un envoi de test vers une adresse autorisée.
5. Activer le module, puis la première campagne réelle après vérification du récapitulatif.

## Tests

- `npm test` lance les tests unitaires : chiffrement, jetons, rendu, variables, quotas, fuseaux, lecture des fichiers, correspondance des colonnes, webhooks…
- Les tests d'intégration du moteur (`tests/emailing-engine.test.ts`) utilisent un fournisseur simulé. Ils ne s'exécutent que si `EMAILING_TEST_DATABASE_URL` désigne une base dont le nom se termine par `_test`, car ils vident les tables `mail_*`. Exemple :

  ```bash
  createdb decenale_emailing_test
  DATABASE_URL=postgres://localhost/decenale_emailing_test npm run db:migrate
  EMAILING_TEST_DATABASE_URL=postgres://localhost/decenale_emailing_test npm test
  ```

  Scénarios couverts :
  - 250 contacts répartis sur 3 jours ;
  - plusieurs campagnes et priorités ;
  - ticks concurrents ;
  - pause et reprise ;
  - redémarrage ;
  - erreur temporaire puis `uncertain` ;
  - quota mensuel ;
  - webhook en double et plainte ;
  - désinscription en cours de campagne ;
  - destinataire non autorisé ;
  - variable manquante ;
  - répartition progressive ;
  - module désactivé ;
  - import avec doublons et désinscrits.

## Limitations connues

- Seuls Resend et la simulation sont fournis. Un autre fournisseur s'ajoute en implémentant l'interface `providers/types.ts`.
- Les importations sont limitées à environ 3,5 Mo par fichier (limite des Server Actions). Au-delà, il faut découper le fichier.
- Les ouvertures et les clics dépendent du suivi activé chez le fournisseur, et restent peu fiables (protection de la vie privée des messageries).
- L'éditeur visuel couvre la mise en forme courante (titres, listes, liens, images, boutons). Pour des mises en page complexes, il faut passer par la source HTML.
- Une campagne lancée garde la version du modèle utilisée à son lancement. Pour passer à la dernière version, il faut le demander explicitement depuis la campagne.
