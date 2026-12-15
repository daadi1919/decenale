# Module « Veille et prospection »

Module du back-office (`/admin/veille`) qui détecte les nouvelles entreprises et les événements de la vie des entreprises à partir de sources publiques. Il qualifie ces entreprises, crée des opportunités commerciales et les transfère dans les demandes existantes en tant que **prospects sortants**.

Il fait partie de l'application : même base PostgreSQL, même authentification, même back-office. Il ne crée ni second CRM ni seconde application.

## Principes

- **Aucune valeur métier par défaut.** Au premier lancement, il n'existe aucun code NAF surveillé, aucun groupe, aucune campagne, aucune zone, aucun calendrier, aucun critère ni seuil de scoring, aucune priorité et aucun statut. Tout se configure depuis le back-office, sans modifier le code ni redéployer.
- **Entrants et sortants restent distincts.**
  - Un prospect transféré est une demande de type `prospect` avec l'origine `outbound`.
  - Il n'a ni formulaire, ni texte de consentement, ni date de consentement. Aucune notification n'est envoyée.
  - Le journal de la demande porte l'événement `veille_transfer`.
  - Les demandes reçues par les formulaires gardent l'origine `inbound`.
  - Les tableaux de bord, la liste et l'export des demandes permettent de filtrer par origine.
- **Aucune donnée n'est inventée.**
  - Un champ absent de toutes les sources reste vide.
  - Les coordonnées ne proviennent que des sources officielles ou du site de l'entreprise, avec la page source, la date et un niveau de confiance. Elles peuvent aussi être saisies manuellement.
  - Aucune coordonnée privée n'est recherchée.
- **Oppositions respectées.** Une entreprise est marquée « opposée à la prospection », sans opportunité ni transfert possible, dans les cas suivants :
  - diffusion partielle dans Sirene (`statutDiffusion = P`) ;
  - opposition commerciale signalée par l'annuaire des entreprises ;
  - unité non diffusible ;
  - `diffusionCommerciale = false` au RNE ;
  - saisie manuelle.

  Les entreprises non diffusibles sont exclues des exports.
- **Dédoublonnage.** Le SIREN est la clé de l'entreprise, le SIRET celle de l'établissement. Une fusion manuelle est possible depuis la fiche. Si une demande existe déjà pour le SIREN, le transfert y rattache l'opportunité au lieu de créer une nouvelle demande.
- **Fusion des sources.** Une source ne remplace que les champs qu'elle a elle-même renseignés, ou les champs vides. Cela évite les allers-retours entre sources. Chaque modification est historisée.

## Rubriques

| Rubrique | Rôle | Droit requis |
| --- | --- | --- |
| Tableau de bord | Indicateurs, entrants et sortants, état des sources et des tâches | `veille:read` |
| Codes NAF | Import des nomenclatures et des tables de correspondance (CSV ou XLSX officiels), choix des codes surveillés | `veille:naf` |
| Groupes | Regroupements libres de codes | `veille:groups` |
| Campagnes | Codes, sources, événements, zone, critères, période, calendrier, enrichissement, création des opportunités | `veille:campaigns` (lancement : `veille:run`) |
| Entreprises | Liste filtrable et exportable ; fiche complète (identité, établissements, dirigeants, coordonnées, événements, historique, fusion) | `veille:read` (modification : `veille:companies`) |
| Événements | Événements détectés, avec source et date | `veille:read` |
| Enrichissement | Suivi des recherches de coordonnées planifiées | `veille:read` (pilotage : `veille:run`) |
| Opportunités | Vue tableau (actions groupées) et vue Kanban (statuts configurables) | `veille:read`, `veille:opportunities`, `veille:transfer` |
| Sources et API | Activation, identifiants chiffrés, test de connexion, quotas et erreurs | `veille:sources` |
| Statistiques | Entrants et sortants par mois, événements, opportunités, usage des sources | `veille:stats` |
| Journaux d'exécution | File de tâches : suspendre, reprendre, annuler, relancer ; journaux | `veille:logs` (actions : `veille:run`) |
| Paramètres | Priorités, statuts, critères et seuils de scoring ; droits des rôles, réglages techniques et conformité (administrateurs) | `veille:scoring`, `settings:write` |

**Droits.**
- Les rôles existants sont conservés et aucun nouveau rôle n'est créé.
- L'administrateur a tous les droits de la veille.
- Les droits des rôles « éditeur » et « commercial » se cochent dans les paramètres ; aucun n'est accordé par défaut.
- Chaque Server Action et chaque route vérifie le droit côté serveur.

## Mise en route

1. **Sources et API** : activez les sources voulues et renseignez les identifiants (clé INSEE, compte INPI). Le BODACC et l'API Recherche d'entreprises n'en demandent pas. Le bouton « Tester la connexion » vérifie l'accès.
2. **Codes NAF** : importez le fichier officiel de l'INSEE, par téléversement (4 Mo au plus) ou par URL https (10 Mo au plus). Une liste de codes va dans la nomenclature indiquée. Une table de correspondance NAF rév. 2 / NAF 2025 est détectée automatiquement : elle crée les deux versions et leurs liens. Choisissez ensuite les codes surveillés.
3. **Groupes** (facultatif).
4. **Campagnes** :
   - une campagne active exige des codes ou des groupes, au moins une source et une zone (ou « France entière ») ;
   - la collecte initiale exige une période ou une profondeur historique ;
   - la création des opportunités est « manuelle » par défaut.
5. **Paramètres** : créez les priorités et les statuts (colonnes du Kanban). Ajoutez des critères de scoring et des seuils si vous voulez une qualification automatique ; sans critère, aucun score n'est calculé.

## Sources

| Source | Accès | Usage dans le module | Limites appliquées |
| --- | --- | --- | --- |
| [INSEE — API Sirene 3.11](https://portail-api.insee.fr/) | Clé d'API gratuite (`X-INSEE-Api-Key-Integration`) | Collecte multicritère (NAF, zone, forme juridique, état, dates de création et de dernier traitement), consultation par SIREN | 1 000 résultats par page, pagination par curseur ; 30 requêtes par minute (appels espacés automatiquement) |
| [INPI — RNE](https://data.inpi.fr/content/editorial/Acces_API_Entreprises) ([documentation technique v4.0](https://www.inpi.fr/sites/default/files/2025-06/documentation%20technique%20API%20formalit%C3%A9s_v4.0.pdf)) | Compte gratuit (identifiant et mot de passe) | Différentiel des entreprises modifiées, consultation par SIREN, noms de domaine déclarés (enrichissement), dirigeants | 100 résultats par page ; 10 000 résultats au plus par requête |
| [BODACC](https://bodacc-datadila.opendatasoft.com/explore/dataset/annonces-commerciales/api/) | Libre | Créations, immatriculations, ventes et cessions, modifications, radiations, procédures collectives | 100 résultats par appel ; décalage + taille ≤ 10 000 (collecte découpée jour par jour) |
| [API Recherche d'entreprises](https://recherche-entreprises.api.gouv.fr/docs/) | Libre | Consultation par SIREN (complète les annonces sans code NAF), collecte par filtres | 25 résultats par page ; 7 appels par seconde (appels espacés automatiquement) ; pas de filtre de date (filtrage local) |
| Site officiel de l'entreprise | Interne | Mentions légales et page contact | robots.txt respecté ; nombre de pages limité ; site retenu seulement s'il est déclaré au RNE ou s'il mentionne le SIREN |

**Comment les sources se complètent.**
- Les annonces du BODACC et le différentiel du RNE ne portent pas toujours de code NAF.
- Le moteur consulte alors, par SIREN, les sources **activées** qui le permettent, dans cet ordre : Sirene, Recherche d'entreprises, RNE.
- Si aucune n'est activée, la tâche le signale dans son journal.

**Absence de source de recherche gratuite sur le Web.**
- Aucune API de recherche Web gratuite n'est utilisée.
- OpenStreetMap (Overpass) n'est pas utilisé : son usage pour de la prospection commerciale sort de sa politique d'utilisation.
- Aucun service payant n'est intégré.

## Exécution

**File de tâches persistante (`veille_jobs`).**
- Une seule tâche active à la fois par campagne ou par entreprise (clé de dédoublonnage).
- Verrouillage `FOR UPDATE SKIP LOCKED` avec bail et signal de vie.
- Traitement par tranches de durée bornée, avec reprise sur curseur après interruption.
- Nouvelles tentatives limitées.
- Une réponse 429 replanifie la tâche sans consommer de tentative.

**Trois façons d'exécuter la file**, toutes avec le même moteur :
1. **Depuis le back-office** : lancer une collecte, enrichir, relancer une tâche ou « Traiter la file maintenant ». Une tranche s'exécute après la réponse (`after()`).
2. **Déclencheur planifié Vercel** : `vercel.json` déclare la planification `veille-tick` (toutes les 15 minutes, chemin `/api/veille/tick`). La route exige `Authorization: Bearer CRON_SECRET`.
   - La tâche planifiée existante (`/api/cron/retention`) est conservée.
   - Sur Vercel, une planification démarre active en Production et inactive en Preview.
   - Sur le plan Hobby, l'heure effective peut être décalée de 15 minutes au plus.
3. **Worker externe** (facultatif, sans limite de durée), depuis n'importe quel serveur Node.js qui accède à la base :

   ```bash
   DATABASE_URL=… AUTH_SECRET=… npm run veille:worker            # en continu
   DATABASE_URL=… AUTH_SECRET=… npm run veille:worker -- --once  # une seule tranche
   ```

   `AUTH_SECRET` doit être celui de l'application (déchiffrement des identifiants d'API).

## Exports

`/admin/export-veille?entite=entreprises|opportunites|evenements&format=csv|xlsx|json&cols=…` (droit `veille:export`).
- Les filtres sont ceux de la liste.
- Les colonnes se choisissent avec le bouton « Exporter ».
- Dans les CSV, le séparateur est `;` et les formules sont neutralisées.
- Les dirigeants ne sont exportés que si le réglage de conformité l'autorise.

## Données

Migrations additives `drizzle/0001_veille_prospection.sql` et `drizzle/0002_veille_company_sources.sql` :
- tables `naf_*` et `veille_*` ;
- dans `leads` : colonne `origin` (défaut `inbound`, les demandes existantes restent entrantes) ; `form_key`, `consent_text` et `consent_at` deviennent facultatifs ;
- nouvelles valeurs d'énumération : type `prospect` et événement `veille_transfer`.

Aucune suppression de table, de colonne ni de donnée.

**Durée de conservation.** La purge RGPD existante (`/api/cron/retention`) s'applique aussi aux prospects sortants transférés.

## Déploiement et base de Preview

- **Production.** `npm run vercel-build` applique les migrations en attente.
- **Preview.** Aucune migration n'est appliquée, sauf si `PREVIEW_DATABASE_ISOLATED=1` est défini. Ne posez cette variable que sur l'environnement Preview d'une branche dont `DATABASE_URL` (et `DATABASE_URL_UNPOOLED`) pointent vers une base distincte, par exemple une branche Neon créée depuis la production.
- **Tant que la Preview partage la base de production :**
  - ne pas pousser la branche, puisque l'intégration Git déploie automatiquement ;
  - ne pas tester les formulaires ;
  - ne pas lancer de collecte.

## Conformité

- **Licence INPI.** Elle interdit d'utiliser les données personnelles du RNE à des fins de prospection commerciale. Par défaut, l'identité des dirigeants n'est donc ni transférée ni exportée. Ces réglages ne doivent être activés qu'après validation de la base légale (RGPD) et des licences. Voir [Accès aux API - Entreprises - Data INPI](https://data.inpi.fr/content/editorial/Acces_API_Entreprises) et [Le Registre national des entreprises](https://www.inpi.fr/ressources/formalites-dentreprises/registre-national-entreprises).
- **Sirene.** Les unités en diffusion partielle ne doivent pas servir à la prospection : elles sont marquées opposées.
- **Identifiants d'API.** Ils sont chiffrés en AES-256-GCM, avec une clé dérivée d'`AUTH_SECRET`, et ne sont jamais renvoyés au navigateur.

## Limites connues

- **Bascule NAF 2025 au 5 janvier 2027.** Avant cette date, les codes NAF 2025 sont interrogés via les variables provisoires `activitePrincipaleNAF25…` de Sirene. Après, les codes rév. 2 ne sont plus interrogeables directement : il faut utiliser les correspondances. La date de bascule se règle dans la source Sirene.
- **BODACC.** Au-delà de 10 000 annonces par jour et par filtre, la collecte est tronquée et le journal le signale.
- **Recherche d'entreprises.** Faute de filtre de date, une collecte par cette source parcourt les résultats des filtres puis filtre localement : il faut la réserver à des périmètres restreints.
- **Événements du RNE.** Le différentiel du RNE produit des événements « modification » génériques : les codes d'événements internes du RNE ne sont pas traduits.
- **Plan Hobby de Vercel.** Fonctions limitées à 300 secondes et planification toutes les 15 minutes au plus. Le plan Hobby est réservé à un usage non commercial : vérifiez les conditions de Vercel pour un usage professionnel.

## Suivi technique, reprise et tâches interrompues

- **Reprise fine** : la position dans la page en cours (`recordIndex`) est enregistrée au plus toutes les 10 secondes et à chaque fin de tranche. Une tranche interrompue reprend à l'enregistrement suivant, sans relire la page ni refaire les consultations par SIREN déjà effectuées.
- **Temps restant** : il est vérifié avant chaque enregistrement. Une page longue (par exemple 100 annonces BODACC consultées une à une auprès de l'API Sirene, limitée à 30 requêtes par minute) ne dépasse donc plus la durée maximale de la fonction.
- **Enregistrement progressif** : chaque entreprise conforme est enregistrée dès son traitement. L'enrichissement des coordonnées est seulement planifié, dans une tâche distincte (`enrich`). La collecte administrative n'attend jamais l'enrichissement.
- **Ordre des consultations par SIREN** : Recherche d'entreprises (7 appels/s), puis API Sirene (30/min), puis RNE. Seules les sources activées dans « Sources et API » sont utilisées. Une source cochée dans une campagne mais non configurée est signalée dans les notes et le journal.
- **Tâches interrompues** : à chaque passage, une tâche « en cours » dont le bail a expiré compte comme une tentative. Elle est journalisée, puis remise en file ou passée en échec au-delà du nombre maximal de tentatives, avec un message explicite. Une campagne ne peut plus rester indéfiniment « en cours ». Une tranche terminée proprement remet ce compteur à zéro.
- **Indicateurs de la fiche campagne** (« Suivi technique de la collecte ») : requêtes, pages, entreprises récupérées, enregistrées et doublons, entreprises hors critères, dirigeants, téléphones et e-mails professionnels, erreurs, source interrogée, dernière activité effective, durée écoulée, dernière erreur.
- **Dates** : le back-office de la veille affiche toutes les dates dans le fuseau Europe/Paris. Les dates restent stockées en UTC.
