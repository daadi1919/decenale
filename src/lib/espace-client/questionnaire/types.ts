/**
 * Types du moteur de questionnaires conversationnels.
 * Ils décrivent des mécanismes génériques (types de réponse, conditions, actions) :
 * aucun contenu métier (question, choix, catégorie de sinistre) n'est défini dans le code.
 */

export const QUESTION_TYPES = [
  { value: 'single_choice', label: 'Choix unique' },
  { value: 'multiple_choice', label: 'Choix multiples' },
  { value: 'short_text', label: 'Texte court' },
  { value: 'long_text', label: 'Texte long' },
  { value: 'yes_no', label: 'Oui ou non' },
  { value: 'date', label: 'Date' },
  { value: 'number', label: 'Nombre' },
  { value: 'amount', label: 'Montant' },
  { value: 'address', label: 'Adresse' },
  { value: 'email', label: 'Adresse e-mail' },
  { value: 'phone', label: 'Téléphone' },
  { value: 'contract_select', label: 'Sélection d’un contrat' },
  { value: 'file_upload', label: 'Envoi de fichiers' },
  { value: 'image_upload', label: 'Envoi de photographies' },
  { value: 'info', label: 'Information (sans réponse)' },
  { value: 'confirmation', label: 'Confirmation' },
] as const;

export type QuestionType = (typeof QUESTION_TYPES)[number]['value'];
export const QUESTION_TYPE_VALUES = QUESTION_TYPES.map((t) => t.value) as [QuestionType, ...QuestionType[]];
export const questionTypeLabel = (t: string) => QUESTION_TYPES.find((x) => x.value === t)?.label ?? t;

export const CHOICE_TYPES: QuestionType[] = ['single_choice', 'multiple_choice'];
export const UPLOAD_TYPES: QuestionType[] = ['file_upload', 'image_upload'];

export interface Choice {
  value: string;
  label: string;
}

export const CONDITION_SOURCES = [
  { value: 'answer', label: 'Réponse à une question' },
  { value: 'contract', label: 'Champ du contrat sélectionné' },
  { value: 'product', label: 'Produit d’assurance' },
  { value: 'partner', label: 'Partenaire' },
] as const;
export type ConditionSource = (typeof CONDITION_SOURCES)[number]['value'];

export const CONDITION_OPS = [
  { value: 'eq', label: 'est égal à' },
  { value: 'neq', label: 'est différent de' },
  { value: 'in', label: 'fait partie de' },
  { value: 'not_in', label: 'ne fait pas partie de' },
  { value: 'contains', label: 'contient' },
  { value: 'not_contains', label: 'ne contient pas' },
  { value: 'empty', label: 'est vide / absent' },
  { value: 'not_empty', label: 'est renseigné' },
  { value: 'gt', label: '>' },
  { value: 'gte', label: '≥' },
  { value: 'lt', label: '<' },
  { value: 'lte', label: '≤' },
  { value: 'is_true', label: 'est « oui »' },
  { value: 'is_false', label: 'est « non »' },
] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number]['value'];

export interface Condition {
  source: ConditionSource;
  /** Clé de question (source « answer ») ou nom de champ (contrat). */
  field: string;
  op: ConditionOp;
  value?: string | number | boolean | string[];
}

export interface ConditionGroup {
  mode: 'all' | 'any';
  conditions: Condition[];
}

export const RULE_ACTIONS = [
  { value: 'show', label: 'Afficher la question uniquement si…' },
  { value: 'hide', label: 'Masquer la question si…' },
  { value: 'require', label: 'Rendre la question obligatoire si…' },
  { value: 'optional', label: 'Rendre la question facultative si…' },
  { value: 'goto', label: 'Après la réponse, passer à la question… si…' },
  { value: 'request_document', label: 'Après la réponse, demander un justificatif si…' },
  { value: 'end', label: 'Après la réponse, terminer le questionnaire si…' },
] as const;
export type RuleAction = (typeof RULE_ACTIONS)[number]['value'];

export interface QuestionRule {
  id: string;
  action: RuleAction;
  when: ConditionGroup;
  /** Question cible (action « goto »). */
  target?: string;
  /** Libellé du justificatif demandé (action « request_document »). */
  documentLabel?: string;
}

export interface QuestionValidation {
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  /** Expression régulière (texte court). */
  pattern?: string;
  /** AAAA-MM-JJ ou « today ». */
  minDate?: string;
  maxDate?: string;
  minSelections?: number;
  maxSelections?: number;
}

export interface UploadSettings {
  /** Types MIME ou extensions acceptés ; vide = réglages généraux de l'espace client. */
  accept?: string[];
  maxFiles?: number;
  maxSizeMb?: number;
  /** Proposer l'appareil photo sur smartphone (images). */
  capture?: boolean;
}

/** Champs de la déclaration que l'administrateur peut alimenter à partir d'une réponse. */
export const CLAIM_TARGET_FIELDS = [
  { value: '', label: 'Réponse uniquement' },
  { value: 'claim.occurredOn', label: 'Date de survenance du sinistre' },
  { value: 'claim.summary', label: 'Résumé du sinistre' },
  { value: 'claim.location', label: 'Lieu du sinistre' },
  { value: 'claim.estimatedAmount', label: 'Montant estimé' },
] as const;
export type ClaimTargetField = (typeof CLAIM_TARGET_FIELDS)[number]['value'];

export interface QuestionDef {
  key: string;
  type: QuestionType;
  label: string;
  /** Message affiché par l'assistant (sinon le libellé). */
  botMessage?: string;
  description?: string;
  required: boolean;
  choices?: Choice[];
  rules?: QuestionRule[];
  validation?: QuestionValidation;
  errorMessage?: string;
  targetField?: ClaimTargetField;
  upload?: UploadSettings;
}

export interface QuestionnaireDefinition {
  questions: QuestionDef[];
  /** Messages facultatifs saisis par l'administrateur. */
  introMessage?: string;
  endMessage?: string;
}

/** Réponse enregistrée : valeur normalisée ou question passée (facultative). */
export interface StoredAnswer {
  value: unknown;
  skipped?: boolean;
}

export interface EngineContext {
  partnerId?: string | null;
  productId?: string | null;
  /** Champs du contrat sélectionné, à plat. */
  contract?: Record<string, unknown> | null;
  /** Contrats que le client peut sélectionner (question « contract_select »). */
  contracts?: { id: string; label: string }[];
}

export interface AddressValue {
  line1: string;
  line2?: string;
  postalCode?: string;
  city: string;
  country?: string;
}
