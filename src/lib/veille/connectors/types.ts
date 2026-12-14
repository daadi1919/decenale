/**
 * Contrat commun des connecteurs. Chaque connecteur ne renvoie que les champs que la
 * source fournit réellement : un champ absent reste absent (jamais de valeur inventée).
 */
import type { DeclaredActivity } from '@/lib/db/schema';
import type { Ctx } from '../engine/context';
import type { CampaignCriteria, EventType } from '../types';

export interface CompanyFields {
  name: string | null;
  commercialName: string | null;
  enseigne: string | null;
  sigle: string | null;
  legalFormCode: string | null;
  legalFormLabel: string | null;
  capitalAmount: string | null;
  capitalCurrency: string | null;
  nafCode: string | null;
  nafLabel: string | null;
  nafNomenclature: string | null;
  mainActivity: string | null;
  creationDate: string | null;
  registrationDate: string | null;
  activityStartDate: string | null;
  adminStatus: string | null;
  headSiret: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  cityCode: string | null;
  department: string | null;
  region: string | null;
  workforceRange: string | null;
  isSoleProprietor: boolean | null;
  diffusionStatus: string | null;
}

export interface EstablishmentRecord {
  siret: string;
  isHead?: boolean;
  name?: string | null;
  enseigne?: string | null;
  address?: string | null;
  postalCode?: string | null;
  city?: string | null;
  cityCode?: string | null;
  department?: string | null;
  nafCode?: string | null;
  creationDate?: string | null;
  adminStatus?: string | null;
  diffusionStatus?: string | null;
}

export interface PersonRecord {
  kind: 'person' | 'company';
  lastName?: string | null;
  firstNames?: string | null;
  denomination?: string | null;
  legalSiren?: string | null;
  role?: string | null;
  roleCode?: string | null;
  startDate?: string | null;
  optOut?: boolean;
}

/** Événement publié tel quel par la source (annonce BODACC, inscription RNE…). */
export interface SourceEvent {
  type: EventType;
  effectiveDate?: string | null;
  publicationDate?: string | null;
  sourceRef: string;
  sourceUrl?: string | null;
  summary?: string | null;
  establishmentSiret?: string | null;
  newValues?: Record<string, unknown>;
}

export interface CompanyRecord {
  siren: string;
  fields: Partial<CompanyFields>;
  establishments?: EstablishmentRecord[];
  people?: PersonRecord[];
  activities?: DeclaredActivity[];
  /** Noms de domaine déclarés (RNE). */
  domains?: string[];
  events?: SourceEvent[];
  /** Opposition à la prospection signalée par la source. */
  optOut?: { reason: string } | null;
  /** La source impose de ne pas rediffuser les données (ex. diffusionINSEE = N). */
  restricted?: boolean;
}

/** Paramètres d'une collecte, dérivés de la campagne (aucune valeur par défaut). */
export interface CollectQuery {
  /** Codes NAF par nomenclature (clé de nomenclature → codes). */
  nafByNomenclature: Record<string, string[]>;
  criteria: CampaignCriteria;
  eventTypes: EventType[];
  /** Départements retenus : saisis + ceux des régions choisies (référentiel geo.api.gouv.fr). */
  departments: string[];
  /** Fenêtre de dates (AAAA-MM-JJ ou horodatage ISO). */
  from: string;
  to: string;
  mode: 'initial' | 'incremental';
  pageSize: number;
}

export interface CollectPage {
  records: CompanyRecord[];
  nextCursor: string | null;
  total?: number | null;
  /** Remarque à journaliser (ex. résultats plafonnés par la source). */
  note?: string;
}

export interface SourceRow {
  key: string;
  config: Record<string, string | number | boolean>;
  credentials: Record<string, string>;
}

export interface FieldSpec {
  key: string;
  label: string;
  help?: string;
  secret?: boolean;
  type?: 'text' | 'url' | 'number' | 'boolean';
  required?: boolean;
}

export interface Connector {
  key: string;
  label: string;
  description: string;
  docUrl: string;
  licence: string;
  /** Mentions de conformité affichées dans « Sources et API ». */
  compliance: string[];
  /** Ce que la source permet de faire, d'après sa documentation officielle. */
  capabilities: { collect: boolean; incremental: boolean; lookup: boolean; enrich: boolean; events: EventType[] };
  credentialFields: FieldSpec[];
  configFields: FieldSpec[];
  /** Nombre maximal d'éléments par page accepté par l'API. */
  maxPageSize: number;
  test(ctx: Ctx, src: SourceRow): Promise<{ ok: boolean; message: string }>;
  collectPage?(ctx: Ctx, src: SourceRow, query: CollectQuery, cursor: string | null): Promise<CollectPage>;
  lookup?(ctx: Ctx, src: SourceRow, siren: string): Promise<CompanyRecord | null>;
}

export class ConfigError extends Error {}
