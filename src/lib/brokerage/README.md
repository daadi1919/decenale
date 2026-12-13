# Modules de courtage (préparation)

Ce dossier accueillera les modules métier futurs, sans refonte du reste :

- `routing.ts` : orientation d'un dossier vers le partenaire approprié (`LeadRouter`).
- Partenaires / grossistes : table `partners` (règles d'éligibilité déclaratives en JSON,
  configuration d'intégration API). Aucun partenaire n'est créé : ils doivent être
  saisis à partir de conventions réellement signées.
- Pièces justificatives : table `lead_documents` (statut demandé / reçu / validé).
- Assignation commerciale : colonne `leads.assigned_to_id` + événement `assigned`.

Règle : aucune règle d'éligibilité ni aucun tarif ne doit être codé sans source
contractuelle du partenaire concerné.
