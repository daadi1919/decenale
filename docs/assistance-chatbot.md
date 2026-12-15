# Assistance : moteur conversationnel et prise en charge humaine

Moteur conversationnel **sans intelligence artificielle générative** : ni LLM, ni RAG, ni API d'IA, ni modèle local, ni service conversationnel externe. Il s'appuie uniquement sur la base de données du projet, une recherche textuelle en TypeScript, des règles métier, des scénarios versionnés et un apprentissage supervisé.

## 1. Vue d'ensemble

| Élément | Où | Rôle |
| --- | --- | --- |
| Widget public | `components/assistance/ChatWidget.tsx` (site public) | Bouton flottant ; la conversation n'est créée qu'à la première ouverture. |
| Espace client | `/espace-client/assistance` | Même panneau (`ChatPanel`), authentifié, avec la liste des conversations du client. |
| API | `/api/assistance`, `/api/assistance/[id]`, `/api/assistance/[id]/fichiers` | Création et reprise d'une conversation, messages, actions, coordonnées, pièces jointes (clients uniquement). |
| Tâche planifiée | `/api/assistance/tick` (toutes les 15 min, `vercel.json` › `schedules`) | Escalade, clôture automatique, conservation des données. Protégée par `CRON_SECRET`. |
| Administration | catégorie « Chatbot & Assistance » (`/admin/assistance/...`) | Vue d'ensemble, conversations (3 colonnes), connaissances, scénarios, apprentissage, équipe, modèles, statistiques, journal, paramètres. |

Les modules sont dans `src/lib/assistance/` :

- **purs, testés** (`tests/assistance.test.ts`) : `config.ts` (droits, états, réglages), `nlu.ts` (compréhension), `text.ts` (anonymisation, variables), `scenario.ts` (moteur de scénarios), `assign.ts` (affectation) ;
- **serveur** : `engine.ts` (orchestration), `handoff.ts` (transfert, prise en main, e-mails), `knowledge.ts` (index), `learning.ts`, `data.ts` (données du client connecté), `access.ts`, `maintenance.ts`, `admin-queries.ts`, `actions.ts` (actions d'administration), `starter.ts` (pack de démarrage).

## 2. Compréhension (`nlu.ts`)

1. **Normalisation** : minuscules, accents et apostrophes retirés, ponctuation supprimée.
2. **Correction orthographique** : un mot inconnu est corrigé vers le mot le plus proche du vocabulaire de la base. La distance tolérée est de 1 jusqu'à 7 lettres, de 2 au-delà. Il n'y a pas de correction en cas d'ambiguïté.
3. **Synonymes** (administrables) : chaque équivalent est remplacé par son terme de référence (« dégât » → « sinistre »).
4. **Racinisation** légère du français et retrait des mots vides.
5. **Similarité** entre la question et chaque formulation (questions types et variantes) :
   - 55 % : Dice pondéré par l'IDF ;
   - 25 % : couverture de la formulation ;
   - 20 % : trigrammes ;
   - un bonus si des mots-clés sont présents ;
   - l'ajustement appris (borné).
6. **Décision** (`decide`), avec des seuils administrables :
   - score ≥ seuil direct (85) **et** écart suffisant avec le deuxième (8) : réponse ;
   - score ≥ seuil de clarification (60) : l'utilisateur choisit parmi au plus 3 sujets ;
   - sinon : « je ne suis pas certain d'avoir compris », puis proposition d'un conseiller après N échecs.

   L'assistant ne choisit **jamais** arbitrairement quand la confiance est insuffisante.
7. **Contexte** : un message court formé de mots connus (« et pour l'attestation ? ») est relu avec la question précédente. Un message de plusieurs questions est découpé (au plus 3 réponses).

Les scores ne sont jamais envoyés au navigateur. Ils apparaissent seulement dans l'administration : détail d'une conversation et page « Tester l'assistant ».

## 3. Base de connaissances

- **Statuts** : Brouillon, En attente de validation, Publiée, À réviser, Désactivée, Archivée.
- **Seules les connaissances publiées, dans leur période de validité et adaptées au canal sont utilisées.** Celles qui sont expirées, désactivées ou non validées ne le sont jamais.
- Une connaissance publiée qui est modifiée revient « en attente ». Chaque opération crée une révision (historique consultable).
- **Natures sensibles** (contractuelle, tarifaire, réglementaire) :
  - la réponse est accompagnée d'un avertissement ;
  - la validation est faite par une autre personne que l'auteur (réglage « quatre yeux », actif par défaut).
- **Variables autorisées** : liste fermée (`text.ts › ANSWER_VARIABLES`).
  - Les valeurs sont préparées par le serveur à partir des seules données du client connecté (`data.ts`).
  - Une variable inconnue est refusée à l'enregistrement.
  - Il n'existe **aucune requête SQL écrite depuis une réponse ou un scénario.**
  - Un visiteur non connecté qui pose une question dépendant de données client est invité à se connecter.
- Le **pack de démarrage** (10 intentions, 10 connaissances, 7 synonymes, 2 scénarios) est importé « en attente » et en brouillon : rien n'est publié sans relecture humaine.

## 4. Scénarios

- **Étapes disponibles** :
  - message ;
  - questions : texte, choix unique ou multiple, oui/non, date, nombre, montant, adresse, e-mail, téléphone ;
  - sélection d'un contrat ou d'un dossier (uniquement ceux du client) ;
  - téléversement ;
  - récapitulatif ;
  - condition ;
  - service métier ;
  - capacité fournisseur ;
  - transfert ;
  - fin.
- **Services autorisés** (liste fermée, `scenario.ts › SCENARIO_SERVICES`) :
  - ouverture de la déclaration de sinistre existante ;
  - résumés des contrats, sinistres et attestations ;
  - lien de devis ;
  - enregistrement des coordonnées.
- **Capacité fournisseur** : elle utilise la couche multifournisseur existante (`supportsOp`). Une opération non proposée suit la branche d'échec ou mène à un conseiller. Aucun point d'accès n'est inventé.
- **Versions** :
  - l'éditeur modifie un brouillon ;
  - la publication valide la définition et crée la version N+1 ;
  - une conversation en cours termine sur la version avec laquelle elle a commencé ;
  - le scénario reprend après rechargement (état dans `chat_conversations.context`) ;
  - « annuler » l'interrompt.

## 5. Transfert et prise en charge humaine

Déclencheurs, chacun activable dans les paramètres :

- demande explicite ;
- réclamation (priorité haute) ;
- urgence (priorité urgente) ;
- échecs ou clarifications répétés ;
- réponse jugée inutile ;
- intention « toujours un conseiller » (garanties, résiliation) ;
- étape de scénario ;
- fournisseur indisponible.

Déroulement :

1. La conversation passe « en attente d'affectation » dans la **même conversation**, avec un message de file d'attente sans promesse de délai et un message hors horaires si besoin.
2. **Affectation automatique** (`assign.ts`), dans cet ordre de priorité :
   - le conseiller référent du client (choisi sur la fiche client) ;
   - la règle de catégorie ;
   - la spécialité ;
   - la charge la plus faible.

   Seuls les collaborateurs habilités, disponibles et sous leur charge maximale sont retenus. S'il n'y en a aucun : file commune.
3. **E-mail interne** :
   - objet : `[Assistance client] Intervention humaine requise – Conversation #CV-AAAA-XXXXXX` ;
   - envoyé une seule fois par transfert ;
   - contenu : historique expurgé (e-mails, téléphones, IBAN, numéros et noms masqués) ;
   - lien vers l'administration, avec connexion requise : **aucun lien public**.
4. **Prise en main** :
   - conditionnelle en base : deux collaborateurs ne peuvent pas prendre la même conversation ;
   - l'assistant est suspendu et ne répond jamais en parallèle ;
   - le collaborateur peut répondre, ajouter une note interne, réaffecter, changer la priorité, mettre en attente (client ou fournisseur), résoudre, rendre la main à l'assistant ou **clôturer** ;
   - **rouvrir** une conversation résolue ou clôturée : réservé à un collaborateur, qui la prend alors en charge (le chatbot reste suspendu).
5. **Côté client** : interrogation toutes les 3 s pendant l'intervention humaine, 8 s sinon. Pour un client de l'espace client, une notification « Réponse d'un conseiller » est envoyée.
6. **E-mail au client** depuis la conversation :
   - statut « accepté par le service d'envoi » : **la distribution n'est jamais annoncée comme garantie** ;
   - statut « non envoyé (service non configuré) » si l'envoi n'est pas paramétré.
   - modèles administrables (« Modèles ») avec les variables `{{client.prenom}}`, `{{conversation.reference}}`, `{{conseiller.nom}}` et `{{cabinet.nom}}`. La référence de conversation n'est substituée que dans ces e-mails, jamais dans les réponses du chatbot ;
   - chaque envoi est tracé dans « E-mails envoyés » sur la conversation.
7. **Escalade** : passé le délai cible sans prise en charge, une relance est envoyée une fois par transfert (tâche planifiée).

## 6. Apprentissage

- **Niveau 1 (automatique, borné)** :
  - un avis utile ou inutile par message, compté une fois par conversation ;
  - ajustement du classement de ±5 points au plus, après 5 avis au minimum ;
  - questions non résolues regroupées et **anonymisées** ;
  - formulations confirmées par plusieurs conversations distinctes : proposées, ou ajoutées automatiquement si le réglage est actif, et jamais pour une information sensible.
- **Niveau 2 (supervisé)** : propositions à valider, notamment une réponse de conseiller transformée en connaissance (bouton « Ajouter à la base de connaissances »), une variante ou un synonyme.
- **L'assistant n'apprend jamais seul qu'un sinistre est couvert, qu'une garantie s'applique ou qu'un tarif est correct.** Toute nouvelle réponse passe par une validation humaine.

Garde-fous complémentaires :

- **Auteurs distincts** : les seuils d'apprentissage automatique (formulations, avis) portent sur des **auteurs distincts** (compte client, sinon empreinte d'adresse, sinon jeton visiteur). Ouvrir plusieurs conversations ne permet pas d'atteindre un seuil seul.
- **Sensibilité obligatoire** : aucune sensibilité par défaut. Le type d'information (général, démarche, contractuel, tarifaire, réglementaire) doit être choisi explicitement :
  - à la création ;
  - à la validation d'une proposition ;
  - avant la soumission ou la publication d'un brouillon issu d'une question non résolue.

## 7. Statistiques (méthodes)

Les indicateurs portent sur les conversations **ouvertes pendant la période**. Une donnée absente affiche « — ».

- **Engagées** : au moins un message de l'utilisateur.
- **Traitées sans conseiller** : conversations engagées sans transfert / conversations engagées.
- **Taux de transfert** : conversations engagées avec au moins un transfert / conversations engagées.
- **Délai de première réponse humaine** : moyenne de (première réponse d'un conseiller − transfert).
- **Durée de résolution** : moyenne de (résolution − ouverture).
- **Utilité** : avis « utile » / avis exprimés.
- **Satisfaction** : moyenne des notes de 1 à 5.
- **Par collaborateur** : collaborateur actuellement affecté.

## 8. Sécurité et RGPD

- **Droits** (`chat:*`), réglés par rôle dans les paramètres (administrateur uniquement). Ils sont vérifiés côté serveur pour chaque page, action et route.
- **Visiteur** :
  - cookie `md_chat` aléatoire, déposé seulement à la première ouverture ; seule son empreinte SHA-256 est stockée ;
  - IP conservée sous forme d'empreinte uniquement.
- **Client** : une conversation n'est lisible que par son propriétaire (contrôle sur `client_id`). Les données dynamiques ne concernent que lui.
- **Protections des API** :
  - contrôle d'origine sur les requêtes d'écriture. Il bloque les requêtes intersites émises par un navigateur (CSRF), mais pas un client hors navigateur, qui peut forger ses en-têtes : la protection contre les abus repose sur les limites ci-dessous ;
  - limitation de débit, stockée en base, donc commune à toutes les instances : création, 20 par heure et par adresse ; messages, 40 par 5 minutes et par conversation, et 120 par 5 minutes et par adresse ; e-mails de transfert, 5 par heure et par adresse (au-delà : événement `notification_rate_limited`, la conversation reste visible dans la boîte de réception) ;
  - tailles bornées : corps JSON de 2 à 8 Ko, message de 2 000 caractères au plus, identifiants au format UUID.
- **Traçabilité** : chaque message d'un client ou d'un visiteur porte une trace technique, visible uniquement des collaborateurs dans la conversation :
  - onglet d'origine (identifiant aléatoire) ;
  - famille et empreinte du navigateur ;
  - empreinte d'adresse ;
  - indicateur de navigateur automatisé ;
  - appel direct hors widget.
  Chaque requête d'écriture (message, choix, contact) est aussi journalisée (« Requête du client (trace) » dans le Journal). Aucune adresse IP n'est conservée en clair.
- **Appareil partagé** : un visiteur anonyme ne reprend automatiquement une conversation que dans les 48 heures suivant son dernier message, sauf si un conseiller la traite.
- **Conversation clôturée** : toute écriture est refusée (409). Seul un collaborateur peut la rouvrir, et il la prend alors en charge.
- **Textes** : affichés sans HTML interprété. Un message rappelle de ne communiquer ni mot de passe ni coordonnées bancaires.
- **Conservation** (réglable, 730 jours par défaut) : les conversations de visiteurs clôturées sont supprimées ; le contenu des conversations clients est effacé, mais leur trace est conservée.

## 9. Mise en service

Procédure complète (sauvegarde, migration, retour arrière, variables, tâche planifiée, activation progressive, validation) : [`mise-en-production-assistance.md`](mise-en-production-assistance.md).

1. Appliquer la migration `drizzle/0005_assistance_chatbot.sql` (additive : 15 tables et une colonne `client_accounts.referent_user_id`).
2. Base de connaissances : importer le pack de démarrage, puis relire et publier les connaissances. Compléter et publier les scénarios.
3. Paramètres :
   - activer les canaux (désactivés par défaut) ;
   - régler les horaires et l'équipe (disponibilités, référents, règles d'affectation).
4. Variables d'environnement :
   - `RESEND_API_KEY` et `NOTIFY_FROM_EMAIL` pour les e-mails internes et clients. Sans elles, aucun e-mail ne part ; le journal l'indique (`notification_not_configured`) et l'interface aussi ;
   - `CRON_SECRET` pour la tâche planifiée ;
   - `NEXT_PUBLIC_SITE_URL` pour les liens.

La page « Vue d'ensemble » affiche une liste de contrôle de mise en service.

## 10. Limites connues

- **Réponses par e-mail** : les réponses d'un client à un e-mail ne sont pas réintégrées dans la conversation. Il faudrait un service de réception (webhook entrant), qui n'est pas configuré. Les e-mails invitent donc à répondre depuis l'espace client.
- **Interrogation périodique** : le temps réel repose sur une interrogation toutes les 3 à 8 s, sans WebSocket. La mise à jour est donc visible avec quelques secondes de décalage.
- **Compréhension** : elle est lexicale, sans compréhension sémantique profonde. Sa qualité dépend des formulations saisies dans la base ; l'outil « Tester l'assistant » et la page Apprentissage servent à l'améliorer.
- **Index en mémoire** : il est mis en cache 60 s par instance. Une publication est donc visible partout en moins d'une minute.
