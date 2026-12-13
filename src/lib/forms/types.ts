export const FIELD_TYPES = [
  'text',
  'email',
  'tel',
  'siren',
  'postal_code',
  'date',
  'number',
  'money',
  'select',
  'radio',
  'multiselect',
  'textarea',
  'consent',
  'trade',
  'trades',
  'product',
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Texte court',
  email: 'E-mail',
  tel: 'Téléphone',
  siren: 'SIREN / SIRET (avec recherche)',
  postal_code: 'Code postal',
  date: 'Date',
  number: 'Nombre',
  money: 'Montant en euros',
  select: 'Liste déroulante',
  radio: 'Choix unique (boutons)',
  multiselect: 'Choix multiples (cases)',
  textarea: 'Texte long',
  consent: 'Case de consentement',
  trade: 'Métier (liste des métiers)',
  trades: 'Métiers secondaires (multiple)',
  product: 'Assurance recherchée (liste des offres)',
};

/** Colonnes « cœur » d'un prospect, alimentées par les champs qui y sont rattachés. */
export const CORE_MAPPINGS = [
  'companyName',
  'siren',
  'firstName',
  'lastName',
  'email',
  'phone',
  'postalCode',
  'primaryTrade',
  'productInterest',
] as const;
export type CoreMapping = (typeof CORE_MAPPINGS)[number];

export const CORE_MAPPING_LABELS: Record<CoreMapping, string> = {
  companyName: 'Dénomination sociale',
  siren: 'SIREN / SIRET',
  firstName: 'Prénom du contact',
  lastName: 'Nom du contact',
  email: 'E-mail',
  phone: 'Téléphone',
  postalCode: 'Code postal',
  primaryTrade: 'Activité principale',
  productInterest: 'Assurance recherchée',
};

/** Données renvoyées par la recherche d'entreprise et pouvant pré-remplir un champ. */
export const AUTOFILL_KEYS = [
  'companyName',
  'legalForm',
  'address',
  'postalCode',
  'city',
  'creationDate',
  'trade',
  'directorFirstName',
  'directorLastName',
] as const;
export type AutofillKey = (typeof AUTOFILL_KEYS)[number];

export const AUTOFILL_LABELS: Record<AutofillKey, string> = {
  companyName: 'Dénomination',
  legalForm: 'Forme juridique',
  address: 'Adresse du siège',
  postalCode: 'Code postal du siège',
  city: 'Ville du siège',
  creationDate: 'Date de création',
  trade: 'Métier déduit du code NAF',
  directorFirstName: 'Prénom du dirigeant',
  directorLastName: 'Nom du dirigeant',
};

export interface FormField {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  placeholder?: string;
  help?: string;
  options?: string[];
  width?: 'full' | 'half';
  mapTo?: CoreMapping | '';
  autofill?: AutofillKey | '';
  /** SIREN : propose « entreprise en création / pas de numéro ». */
  allowNone?: boolean;
  min?: number;
  max?: number;
}

export interface FormStep {
  id: string;
  /** Libellé court de la barre de progression. */
  title: string;
  legend: string;
  intro?: string;
  fields: FormField[];
}

/** Définition publique transmise au composant client. */
export interface PublicFormDefinition {
  key: string;
  type: 'quote' | 'callback' | 'contact';
  steps: FormStep[];
  submitLabel: string;
  successTitle: string;
  successMessage: string;
  consentText: string;
}

/**
 * Le prospect est enregistré dès la validation de l'étape qui contient le consentement.
 * Les étapes suivantes sont des compléments facultatifs.
 */
export function captureStepIndex(steps: FormStep[]): number {
  const i = steps.findIndex((s) => s.fields.some((f) => f.type === 'consent'));
  return i === -1 ? steps.length - 1 : i;
}
