# Espace client, contrats et gestion conversationnelle des sinistres

Module intégré à l'application existante (même application Next.js, même base PostgreSQL, même back-office). Aucun partenaire, endpoint, questionnaire, statut ou calendrier de synchronisation n'est créé par défaut : tout se configure depuis `/admin/espace-client`.

## Sommaire

1. [Parcours client](#parcours-client)
2. [Back-office](#back-office)
3. [Comptes clients et sécurité](#comptes-clients-et-sécurité)
4. [Questionnaires](#questionnaires)
5. [Déclaration, validation et transmission](#déclaration-validation-et-transmission)
6. [Partenaires et API](#partenaires-et-api)
7. [Synchronisation, webhooks et file de traitement](#synchronisation-webhooks-et-file-de-traitement)
8. [Statuts](#statuts)
9. [Notifications](#notifications)
10. [Fichiers](#fichiers)
11. [Données (migration 0003)](#données-migration-0003)
12. [Coûts potentiels](#coûts-potentiels)
13. [Kobalt : en attente de documentation](#kobalt--en-attente-de-documentation)
14. [Limites connues](#limites-connues)
15. [Tests](#tests)

## Parcours client

`/espace-client` (lien « Espace client » dans l'en-tête et le menu mobile du site) :

| Rubrique | Contenu |
| --- | --- |
| Tableau de bord | contrats, dossiers en cours, pièces demandées, messages non lus |
| Mon compte | identité, téléphone, changement d'e-mail (vérification), mot de passe, fermeture des autres sessions |
| Mes contrats | contrats de l'entreprise ; garanties, plafonds et franchises **uniquement s'ils sont renseignés** |
| Attestations / Documents | documents rendus visibles par le cabinet ou récupérés auprès du partenaire |
| Déclarer un sinistre | choix du contrat puis du questionnaire applicable, parcours conversationnel |
| Mes sinistres | suivi, échanges, pièces demandées, informations communiquées par le partenaire |
| Échanges / Notifications | fils de discussion par dossier, notifications dans l'espace |

Pages publiques : connexion, inscription (affichée seulement si l'inscription libre est activée), mot de passe oublié, activation, vérification d'e-mail, réinitialisation.

## Back-office

`/admin/espace-client`, entrée « Espace client » du menu Suivi, avec la même charte que le reste du back-office :

- **Tableau de bord** : statistiques (comptes, contrats, déclarations, transmissions à traiter, messages non lus, pièces en attente, tâches en échec).
- **Clients** : création (avec pré-remplissage depuis une demande : `?lead=<id>`), activation, suspension (ferme les sessions), entreprises rattachées, références chez les partenaires, documents.
- **Entreprises assurées** : rapprochement avec la veille (même SIREN) et les demandes entrantes (affichage seulement : aucun prospect ne devient client automatiquement).
- **Contrats** : saisie manuelle (garanties « libellé | plafond | franchise » recopiées du contrat), historique des modifications, documents et attestations.
- **Sinistres** : messages au client et **notes internes** (distinctes, avec auteur), demandes de pièces, relance ou passage en traitement manuel, confirmation de réception reçue hors API (justification obligatoire), saisie d'un statut communiqué par le partenaire, statut client, clôture, historique complet, appels au partenaire.
- **Questionnaires** : éditeur, règles conditionnelles, associations, aperçu, publication de versions, duplication, activation.
- **Partenaires et API** : voir plus bas.
- **Notifications** : modèles par événement, historique des envois.
- **Journaux** : file de traitement (relance, annulation, traitement immédiat) et journal technique.
- **Paramètres** (administrateurs) : droits des rôles éditeur et commercial, inscription libre, formats et tailles de fichiers, texte de validation, réglages techniques, statuts présentés aux clients.

Droits : l'administrateur a tout ; les autres rôles n'ont **aucun droit par défaut** (`ec:read`, `ec:clients`, `ec:contracts`, `ec:claims`, `ec:transmit`, `ec:questionnaires`, `ec:partners`, `ec:notifications`, `ec:logs`). Tous les droits sont vérifiés côté serveur dans chaque action.

## Comptes clients et sécurité

- Comptes **distincts** des comptes du personnel (`client_accounts`, cookie `md_client`, sessions en base).
- Mot de passe : scrypt (même fonction que le back-office), 12 caractères minimum.
- Jetons à usage unique, stockés hachés : activation (72 h), vérification d'e-mail (48 h), réinitialisation (1 h).
- Limitation de débit sur la connexion, l'inscription, la réinitialisation et les envois de fichiers.
- Réponses neutres (pas d'énumération des comptes).
- Le proxy redirige toute page privée vers `/espace-client/connexion` sans cookie ; chaque page et chaque action revérifie la session.
- Chaque client n'accède qu'à ses dossiers et aux contrats de ses entreprises (contrôles côté serveur).

## Questionnaires

- 16 types de réponse : choix unique, choix multiples, texte court, texte long, oui/non, date, nombre, montant, adresse, e-mail, téléphone, sélection d'un contrat, fichiers, photographies, information, confirmation.
- Règles : afficher si, masquer si, obligatoire si, facultative si, passer à, demander un justificatif, terminer. Conditions sur une réponse précédente, un champ du contrat, le produit ou le partenaire ; combinaison « toutes » ou « au moins une ».
- Associations : partenaire, produit, type de contrat, type de sinistre (libellé). Sans association, le questionnaire s'applique à tous les contrats.
- Une réponse peut alimenter un champ de la déclaration (date, résumé, lieu, montant estimé).
- **Versions** : l'édition porte sur un brouillon ; la publication contrôle la cohérence et crée une version figée. Chaque déclaration copie la définition de la version utilisée : modifier un questionnaire n'altère jamais un dossier existant.
- Aucun choix n'est présélectionné et aucune question métier n'est codée en dur.

## Déclaration, validation et transmission

1. Le client choisit un contrat puis un questionnaire actif applicable.
2. Parcours conversationnel : progression, retour en arrière, modification d'une réponse, reprise du brouillon, envoi de fichiers avec barre de progression (appareil photo proposé sur mobile).
3. Récapitulatif, puis **validation explicite** (case à cocher, texte paramétrable) : horodatage, copie figée (réponses, contrat, empreintes SHA-256 des fichiers), clé d'idempotence.
4. Transmission :
   - partenaire avec opération « Déclaration de sinistre » configurée : tâche mise en file, envoyée avec les correspondances de champs et, si le partenaire en documente une, l'en-tête d'idempotence ;
   - sinon : **traitement par le cabinet** (état « manuel »).
5. **Aucune confirmation n'est affichée tant que le partenaire n'a pas accusé réception** (réponse de succès de son API, ou confirmation saisie par le cabinet avec justification).
6. Erreurs :

   | Situation | Résultat |
   | --- | --- |
   | 429 / 503, ou 5xx sur appel idempotent | nouvelle tentative (60 s × 2ⁿ, au plus 6 h) |
   | 5xx ou coupure réseau sur appel non idempotent | état « à vérifier », sans relance automatique (risque de doublon) ; le cabinet vérifie puis relance |
   | 4xx, correspondance obligatoire manquante | état « erreur », intervention du cabinet |

Après validation : messages client / cabinet / partenaire, réponses aux demandes de pièces, transmission des pièces et messages au partenaire si les opérations correspondantes existent.

## Partenaires et API

Connecteurs disponibles :

| Connecteur | Usage |
| --- | --- |
| Sans API | tout est traité par le cabinet |
| API HTTP/JSON configurable | entièrement paramétré dans le back-office |
| Kobalt (adaptateur dédié) | réservé ; aucune capacité tant que la documentation n'est pas fournie |

Pour chaque partenaire (section 44) :

- fiche, activation ou désactivation, identifiant technique ;
- environnement utilisé (sandbox ou production) ;
- configuration par environnement : URL de base (HTTPS, hôte public uniquement), authentification (aucune, clé en en-tête ou en paramètre, Bearer, Basic, OAuth2 client credentials), en-têtes non secrets ;
- identifiants **chiffrés** (AES-256-GCM, clé dérivée d'`AUTH_SECRET`) par environnement : jamais réaffichés, jamais envoyés au navigateur, jamais journalisés ;
- opérations : test, contrats, documents d'un contrat, téléchargement, déclaration, envoi de pièce, consultation d'un sinistre, messages, envoi de message, demandes de pièces. Pour chacune : méthode, chemin avec variables (`{claim.externalId}`…), paramètres, mode de corps, codes de succès, chemin de liste, champs lus dans la réponse ;
- correspondances de champs (source → champ de l'API, type, format de date, transformation, obligatoire), éventuellement par questionnaire ;
- correspondances de statuts (code partenaire → statut client, clôture) ;
- produits, webhook, fréquences de synchronisation, test de connexion (possible avant activation), synchronisation manuelle, journaux et derniers appels.

Une intégration n'est considérée comme opérationnelle qu'après un test réussi sur l'environnement concerné.

## Synchronisation, webhooks et file de traitement

- File persistante `ec_jobs` (verrouillage `FOR UPDATE SKIP LOCKED`, bail de 6 min, reprises, déduplication).
- Traitement :
  - juste après l'action qui crée une tâche (`after()`) ;
  - par la tâche planifiée `espace-client-tick` (`vercel.json`, toutes les 15 min, `GET /api/espace-client/tick` protégé par `CRON_SECRET`) ;
  - ou à la demande depuis les journaux.
- Synchronisations périodiques : **aucune par défaut**. Les fréquences se saisissent par partenaire (0 = manuelle, minimum 15 min) et la tâche planifiée ne fait que les exécuter.
- Webhook : `POST /api/partenaires/<identifiant>/webhook`, vérifié par secret d'en-tête ou HMAC-SHA256. Il déclenche seulement une synchronisation du dossier : le contenu reçu n'est jamais appliqué tel quel.

## Statuts

Quatre notions distinctes, toutes historisées (`claim_status_history`) :

- **déclaration** : brouillon, validée, abandonnée ;
- **transmission** : non transmise, en attente, en cours, confirmée, erreur, à vérifier, traitement par le cabinet ;
- **statut du partenaire** : code et libellé conservés **sans modification** ;
- **statut présenté au client** : liste définie par le cabinet, attribuée à la main ou par correspondance. Sans statut, le client voit un libellé neutre qui n'annonce jamais de décision.

## Notifications

- Dans l'espace client par défaut.
- Par e-mail seulement si le modèle de l'événement l'active **et** si l'envoi existant (Resend : `RESEND_API_KEY`, `NOTIFY_FROM_EMAIL`) est configuré. Aucun SMS ni autre service.
- Textes par défaut neutres, modifiables (variable `{reference}`).

## Fichiers

- Formats autorisés : à choisir dans les paramètres (aucun par défaut, donc aucun envoi possible tant que rien n'est coché).
- Le type est déterminé par le **contenu réel** du fichier, pas par son extension.
- Taille maximale : 4 Mo par fichier (limite de 4,5 Mo du corps des requêtes Vercel). Une question peut restreindre encore les formats, la taille et le nombre de fichiers.
- Stockage :
  - **Vercel Blob privé** si `BLOB_PRIVATE_READ_WRITE_TOKEN` est défini ;
  - sinon **en base** (table `client_file_blobs`).
- Téléchargement uniquement via des routes contrôlées :
  - `/espace-client/fichiers/<id>` : propriétaire et document visible ;
  - `/admin/espace-client/fichiers/<id>` : droit `ec:read`.

## Données (migration 0003)

`drizzle/0003_espace_client.sql` est **additive** : nouvelles tables, nouveaux types et colonnes ajoutées à `partners`, sans suppression ni modification destructive.

- Tables créées : `client_accounts`, `client_sessions`, `client_tokens`, `insured_companies`, `client_company_links`, `partner_external_refs`, `partner_products`, `claim_client_statuses`, `partner_status_mappings`, `partner_field_mappings`, `contracts`, `contract_history`, `questionnaires`, `questionnaire_questions`, `questionnaire_versions`, `claims`, `claim_answers`, `claim_status_history`, `claim_messages`, `claim_document_requests`, `client_files`, `client_file_blobs`, `partner_transmissions`, `notification_templates`, `client_notifications`, `ec_jobs`, `ec_logs`, `partner_sync_states`.
- Application : `npm run db:migrate`, ou `DATABASE_URL=… npx tsx scripts/migrate.ts`.
- Sur une Preview, les migrations ne s'exécutent que si `PREVIEW_DATABASE_ISOLATED=1`.

## Coûts potentiels

Aucun abonnement n'a été souscrit et aucune dépense engagée. Postes qui pourraient en entraîner selon l'usage :

| Poste | Quand | Remarque |
| --- | --- | --- |
| Vercel Blob privé | seulement si `BLOB_PRIVATE_READ_WRITE_TOKEN` est configuré | facturé au stockage et au transfert selon la grille Vercel ; sans lui, les fichiers vont en base |
| Stockage Neon | fichiers stockés en base, croissance des tables | dépend du forfait Neon (quota gratuit limité) |
| Exécutions de fonctions Vercel | tâche planifiée toutes les 15 min, traitements après réponse | compris dans les quotas du forfait actuel tant qu'ils ne sont pas dépassés |
| E-mails Resend | seulement si l'e-mail est activé dans un modèle | dépend du forfait Resend déjà en place |
| API des partenaires | selon leurs conditions | à vérifier contractuellement avant toute activation en production |

Aucune API d'intelligence artificielle n'est utilisée.

## Kobalt : en attente de documentation

Recherche effectuée : aucune documentation technique publique de l'API de Kobalt Assurances (ex-RCDPro, groupe Prowess) n'a été trouvée. L'adaptateur `kobalt` ne déclare donc **aucune capacité**, et les dossiers rattachés sont traités par le cabinet.

À obtenir auprès de Kobalt avant toute intégration :

1. documentation de l'API (URL sandbox et production, format, versionnement) ;
2. mode d'authentification et identifiants de test ;
3. identification d'un assuré ou d'un contrat (numéro de contrat, SIREN, identifiant client) ;
4. endpoints :
   - contrats ;
   - documents et attestations ;
   - déclaration de sinistre ;
   - pièces jointes (formats, taille) ;
   - consultation d'un sinistre ;
   - messages ;
   - demandes de pièces ;
5. idempotence : en-tête ou identifiant de dé-duplication ;
6. liste des statuts de sinistre et leur signification ;
7. webhooks : événements, signature, nouvelles tentatives ;
8. quotas, limites, conditions d'usage et coûts éventuels ;
9. environnement de test permettant une déclaration fictive (aucune déclaration réelle ne doit servir de test).

Selon la documentation, deux voies d'intégration :
- si l'API est en REST/JSON classique : créer le partenaire avec le connecteur « API HTTP/JSON configurable » ;
- sinon : implémenter `src/lib/espace-client/connectors/kobalt.ts`.

Orus, également cité, relève de la même démarche.

## Limites connues

- Fichiers de 4 Mo au maximum : un envoi direct vers le stockage serait nécessaire au-delà.
- Forfait Vercel Hobby :
  - la tâche planifiée tourne au mieux toutes les 15 minutes, avec un décalage aléatoire pouvant aller jusqu'à 15 minutes ;
  - les traitements immédiats après une action compensent pour les transmissions.
- Les tâches planifiées sont inactives sur les Previews tant qu'elles n'y sont pas activées.
- Le stockage des fichiers en base convient à de faibles volumes.
- Les e-mails dépendent de la configuration Resend existante. Sans elle, les liens d'activation se génèrent depuis la fiche client pour être transmis manuellement.
- Le connecteur générique couvre les API REST/JSON. Un protocole propriétaire (SOAP, signature spécifique) demande un adaptateur dédié.
- Pas d'ESLint configuré dans le projet : contrôle par `tsc` et les tests.

## Tests

- `npm test` : tests unitaires (`tests/espace-client.test.ts`), sur des fonctions pures, avec `fetch` simulé et sans réseau. Ils couvrent :
  - le moteur de questionnaires (affichage conditionnel, passer à, terminer, obligatoire si, justificatifs, validation des types, contrôles de publication) ;
  - les correspondances de champs ;
  - la détection du type réel des fichiers ;
  - les réglages par défaut neutres et les droits ;
  - le libellé client sans fausse confirmation ;
  - le chiffrement des identifiants ;
  - le connecteur HTTP : idempotence, authentification, encodage des variables, refus de HTTP et des hôtes privés, opérations non activées.
- `npm run typecheck`, `npm run build`.
- Scénario de bout en bout exécuté sur une base locale de test, avec des données synthétiques et un partenaire simulé :
  - création, réponses, refus d'une date future ;
  - validation figée ;
  - erreur 500 puis nouvelle tentative avec la même clé d'idempotence ;
  - confirmation uniquement après l'accusé du partenaire, sans doublon ;
  - synchronisation du statut partenaire, conservé tel quel, et correspondance vers le statut client ;
  - réponse du client et notifications.
