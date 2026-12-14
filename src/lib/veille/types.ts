/**
 * Types partagés du module « Veille et prospection ».
 * Fichier pur (aucun accès base ou réseau) : utilisable par le moteur, le worker externe et les tests.
 *
 * Règle du module : aucune valeur métier par défaut. Les listes ci-dessous sont des
 * catalogues de choix (types d'événements, opérateurs…), jamais des présélections.
 */

/* ───────────── Événements ───────────── */

export const EVENT_TYPES = [
  { value: 'company_created', label: 'Création d’entreprise' },
  { value: 'registered', label: 'Immatriculation' },
  { value: 'activity_started', label: 'Début d’activité' },
  { value: 'establishment_created', label: 'Création d’établissement' },
  { value: 'takeover', label: 'Reprise d’entreprise' },
  { value: 'sale_transfer', label: 'Vente ou cession' },
  { value: 'goodwill_acquisition', label: 'Acquisition d’un fonds de commerce' },
  { value: 'officer_change', label: 'Changement de dirigeant' },
  { value: 'main_activity_change', label: 'Changement d’activité principale' },
  { value: 'activity_added', label: 'Ajout d’une activité' },
  { value: 'naf_change', label: 'Modification du code NAF' },
  { value: 'head_office_transfer', label: 'Transfert du siège social' },
  { value: 'legal_form_change', label: 'Transformation juridique' },
  { value: 'name_change', label: 'Modification de la dénomination' },
  { value: 'modification', label: 'Modification (annonce BODACC)' },
  { value: 'reactivation', label: 'Réactivation' },
  { value: 'cessation', label: 'Cessation d’activité' },
  { value: 'deregistration', label: 'Radiation' },
  { value: 'collective_procedure', label: 'Procédure collective' },
  { value: 'liquidation', label: 'Liquidation judiciaire' },
] as const;

export type EventType = (typeof EVENT_TYPES)[number]['value'];
export const EVENT_TYPE_VALUES = EVENT_TYPES.map((e) => e.value) as [EventType, ...EventType[]];
export const eventLabel = (t: string) => EVENT_TYPES.find((e) => e.value === t)?.label ?? t;

export const EVENT_PROCESSING = [
  { value: 'new', label: 'À traiter' },
  { value: 'reviewed', label: 'Consulté' },
  { value: 'converted', label: 'Opportunité créée' },
  { value: 'ignored', label: 'Ignoré' },
] as const;

/* ───────────── Coordonnées ───────────── */

export const CONTACT_KINDS = [
  { value: 'phone', label: 'Téléphone' },
  { value: 'email', label: 'E-mail' },
  { value: 'website', label: 'Site internet' },
  { value: 'contact_page', label: 'Page de contact' },
  { value: 'profile_page', label: 'Page professionnelle' },
] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number]['value'];
export const CONTACT_KIND_VALUES = CONTACT_KINDS.map((c) => c.value) as [ContactKind, ...ContactKind[]];

export const CONTACT_SCOPES = [
  { value: 'company', label: 'Entreprise' },
  { value: 'establishment', label: 'Établissement' },
  { value: 'named_contact', label: 'Contact professionnel désigné' },
] as const;
export type ContactScope = (typeof CONTACT_SCOPES)[number]['value'];

export const VERIFICATION_STATUSES = [
  { value: 'unverified', label: 'Non vérifiée' },
  { value: 'verified', label: 'Vérifiée' },
  { value: 'invalid', label: 'Invalide' },
  { value: 'manual', label: 'Saisie manuelle' },
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number]['value'];

/* ───────────── Campagnes ───────────── */

export interface RuleCondition {
  field: ScoringField;
  operator: RuleOperator;
  /** Valeur(s) comparée(s). Liste séparée par des virgules pour in / not_in. */
  value?: string;
}

export interface CampaignCriteria {
  /** France entière : aucune restriction géographique (doit être choisi explicitement). */
  wholeCountry?: boolean;
  regions?: string[];
  departments?: string[];
  /** Codes commune INSEE. */
  communes?: string[];
  postalCodes?: string[];
  /** Catégories juridiques (codes INSEE, ex. 5710). */
  legalForms?: string[];
  /** Ancienneté de l'entreprise, en mois (bornes incluses). */
  minAgeMonths?: number;
  maxAgeMonths?: number;
  /** Période de recherche sur la date de création (AAAA-MM-JJ). */
  periodFrom?: string;
  periodTo?: string;
  /** Profondeur historique de la collecte initiale, en jours. */
  historyDepthDays?: number;
  /**
   * Inclure les codes correspondants des autres versions de la nomenclature (tables de
   * correspondance importées). Non coché par défaut : choix de l'utilisateur.
   */
  includeCorrespondences?: boolean;
  /** États administratifs retenus : A (actif), C (cessé). */
  adminStatuses?: string[];
  /** Critères commerciaux d'inclusion (tous doivent être vrais) et d'exclusion (un seul suffit). */
  include?: RuleCondition[];
  exclude?: RuleCondition[];
  /**
   * Création des opportunités pour les événements retenus : manuelle (défaut, rien
   * d'automatique), pour chaque événement, ou seulement si le scoring qualifie l'entreprise.
   */
  opportunityMode?: OpportunityMode;
}

export const OPPORTUNITY_MODES = [
  { value: 'manual', label: 'Manuelle uniquement' },
  { value: 'all_events', label: 'Pour chaque événement retenu' },
  { value: 'qualified', label: 'Si l’entreprise est qualifiée par le scoring' },
] as const;
export type OpportunityMode = (typeof OPPORTUNITY_MODES)[number]['value'];

export type ScheduleConfig =
  | { mode: 'manual' }
  | { mode: 'interval'; everyMinutes: number }
  | { mode: 'daily'; times: string[]; weekdays?: number[] }
  | { mode: 'monthly'; days: number[]; times: string[] };

export interface EnrichmentPlan {
  enabled: boolean;
  /** Délais entre deux tentatives, en heures. La dernière valeur est réutilisée. */
  delaysHours: number[];
  maxAttempts: number;
  sources: string[];
  /** Informations recherchées. */
  targets: ContactKind[];
  /** Arrêt dès que toutes les cibles sont trouvées, ou dès qu'une seule l'est. */
  stopWhen: 'all_found' | 'any_found';
  /** Plage horaire autorisée (HH:MM, heure de Paris). Vide = toute la journée. */
  windowStart?: string;
  windowEnd?: string;
}

/* ───────────── Qualification ───────────── */

export const SCORING_FIELDS = [
  { value: 'nafCode', label: 'Code NAF', kind: 'text' },
  { value: 'legalFormCode', label: 'Forme juridique (code)', kind: 'text' },
  { value: 'department', label: 'Département', kind: 'text' },
  { value: 'postalCode', label: 'Code postal', kind: 'text' },
  { value: 'region', label: 'Région (code)', kind: 'text' },
  { value: 'adminStatus', label: 'État administratif (A/C)', kind: 'text' },
  { value: 'workforceRange', label: 'Tranche d’effectif', kind: 'text' },
  { value: 'ageMonths', label: 'Ancienneté (mois)', kind: 'number' },
  { value: 'hasPhone', label: 'Téléphone professionnel trouvé', kind: 'bool' },
  { value: 'hasEmail', label: 'E-mail professionnel trouvé', kind: 'bool' },
  { value: 'hasWebsite', label: 'Site internet trouvé', kind: 'bool' },
  { value: 'establishments', label: 'Nombre d’établissements', kind: 'number' },
  { value: 'eventTypes', label: 'Événement détecté (type)', kind: 'list' },
  { value: 'campaignIds', label: 'Campagne (identifiant)', kind: 'list' },
] as const;
export type ScoringField = (typeof SCORING_FIELDS)[number]['value'];

export const RULE_OPERATORS = [
  { value: 'equals', label: 'est égal à' },
  { value: 'not_equals', label: 'est différent de' },
  { value: 'in', label: 'fait partie de' },
  { value: 'not_in', label: 'ne fait pas partie de' },
  { value: 'starts_with', label: 'commence par' },
  { value: 'gte', label: '≥' },
  { value: 'lte', label: '≤' },
  { value: 'is_true', label: 'est vrai' },
  { value: 'is_false', label: 'est faux' },
] as const;
export type RuleOperator = (typeof RULE_OPERATORS)[number]['value'];

/** Faits connus d'une entreprise, servant au scoring et aux critères commerciaux. */
export interface CompanyFacts {
  nafCode?: string | null;
  legalFormCode?: string | null;
  department?: string | null;
  postalCode?: string | null;
  region?: string | null;
  adminStatus?: string | null;
  workforceRange?: string | null;
  ageMonths?: number | null;
  hasPhone?: boolean;
  hasEmail?: boolean;
  hasWebsite?: boolean;
  establishments?: number;
  eventTypes?: string[];
  campaignIds?: string[];
}

/* ───────────── Tâches ───────────── */

export const JOB_TYPES = [
  { value: 'collect', label: 'Collecte initiale' },
  { value: 'sync', label: 'Synchronisation incrémentale' },
  { value: 'enrich', label: 'Enrichissement' },
  { value: 'transfer', label: 'Traitement commercial' },
] as const;
export type JobType = (typeof JOB_TYPES)[number]['value'];

export const JOB_STATUSES = [
  { value: 'queued', label: 'En attente', tone: 'bg-slate-100 text-slate-700' },
  { value: 'running', label: 'En cours', tone: 'bg-blue-100 text-blue-800' },
  { value: 'paused', label: 'Suspendue', tone: 'bg-amber-100 text-amber-800' },
  { value: 'succeeded', label: 'Terminée', tone: 'bg-emerald-100 text-emerald-800' },
  { value: 'failed', label: 'En échec', tone: 'bg-red-100 text-red-800' },
  { value: 'cancelled', label: 'Annulée', tone: 'bg-slate-200 text-slate-600' },
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number]['value'];

export const CAMPAIGN_STATUSES = [
  { value: 'draft', label: 'Brouillon', tone: 'bg-slate-100 text-slate-700' },
  { value: 'active', label: 'Active', tone: 'bg-emerald-100 text-emerald-800' },
  { value: 'paused', label: 'Suspendue', tone: 'bg-amber-100 text-amber-800' },
  { value: 'disabled', label: 'Désactivée', tone: 'bg-slate-200 text-slate-600' },
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number]['value'];

export const ENRICHMENT_STATES = [
  { value: 'scheduled', label: 'Programmé' },
  { value: 'running', label: 'En cours' },
  { value: 'paused', label: 'Suspendu' },
  { value: 'cancelled', label: 'Annulé' },
  { value: 'completed', label: 'Terminé' },
  { value: 'exhausted', label: 'Tentatives épuisées' },
] as const;

export const TRANSFER_STATUSES = [
  { value: 'not_transferred', label: 'Non transmise' },
  { value: 'transferred', label: 'Transmise (nouveau prospect)' },
  { value: 'linked_existing', label: 'Rattachée à une demande existante' },
] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number]['value'];

export const label = <T extends { value: string; label: string }>(list: readonly T[], v: string | null | undefined) =>
  list.find((x) => x.value === v)?.label ?? (v || '—');
