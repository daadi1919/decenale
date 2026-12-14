/**
 * Contrat commun des connecteurs partenaires. Le moteur métier (déclarations, sinistres,
 * contrats) ne connaît que ces opérations : aucun fournisseur n'y est codé en dur.
 * Une opération n'est utilisée que si l'administrateur l'a configurée (capacité déclarée).
 */
import { z } from 'zod';

export const OPERATIONS = [
  { key: 'test', label: 'Test de connexion', kind: 'single' },
  { key: 'list_contracts', label: 'Contrats d’un client ou d’une entreprise', kind: 'list' },
  { key: 'list_contract_documents', label: 'Documents et attestations d’un contrat', kind: 'list' },
  { key: 'download_document', label: 'Téléchargement d’un document', kind: 'binary' },
  { key: 'submit_claim', label: 'Déclaration de sinistre', kind: 'single' },
  { key: 'upload_claim_file', label: 'Transmission d’un justificatif ou d’une photographie', kind: 'single' },
  { key: 'get_claim', label: 'Consultation d’un sinistre (statut, expertise, décision, indemnisation)', kind: 'single' },
  { key: 'list_claim_messages', label: 'Messages d’un sinistre', kind: 'list' },
  { key: 'send_claim_message', label: 'Envoi d’une réponse du client', kind: 'single' },
  { key: 'list_document_requests', label: 'Demandes de pièces complémentaires', kind: 'list' },
] as const;
export type OperationKey = (typeof OPERATIONS)[number]['key'];
export const OPERATION_KEYS = OPERATIONS.map((o) => o.key) as [OperationKey, ...OperationKey[]];

/** Champs normalisés que la configuration peut extraire des réponses, par opération. */
export const OUTPUT_FIELDS: Record<OperationKey, string[]> = {
  test: [],
  list_contracts: ['externalId', 'number', 'status', 'insurerName', 'productLabel', 'productCode', 'contractType', 'effectiveDate', 'expiryDate', 'activities'],
  list_contract_documents: ['externalId', 'title', 'kind', 'filename', 'contentType', 'url', 'validFrom', 'validUntil'],
  download_document: [],
  submit_claim: ['externalId', 'statusCode', 'statusLabel'],
  upload_claim_file: ['externalId'],
  get_claim: ['statusCode', 'statusLabel', 'closed', 'expertise', 'decision', 'indemnity', 'closure'],
  list_claim_messages: ['externalId', 'body', 'createdAt', 'author'],
  send_claim_message: ['externalId'],
  list_document_requests: ['externalId', 'title', 'description', 'status'],
};

/** Variables utilisables dans les chemins et paramètres : {claim.externalId}, {company.siren}… */
export const TEMPLATE_VARIABLES = [
  'client.externalId',
  'client.email',
  'company.externalId',
  'company.siren',
  'contract.externalId',
  'contract.number',
  'claim.externalId',
  'claim.reference',
  'claim.idempotencyKey',
  'document.externalId',
  'file.filename',
] as const;

const kv = z.array(z.object({ name: z.string().trim().min(1).max(100), value: z.string().max(2000) })).max(30).catch([]);

export const AUTH_TYPES = [
  { value: 'none', label: 'Aucune' },
  { value: 'api_key_header', label: 'Clé d’API dans un en-tête' },
  { value: 'api_key_query', label: 'Clé d’API dans l’URL' },
  { value: 'bearer', label: 'Jeton « Bearer » fixe' },
  { value: 'basic', label: 'Identifiant et mot de passe (Basic)' },
  { value: 'oauth2_client_credentials', label: 'OAuth 2.0 (client credentials)' },
] as const;
export type AuthType = (typeof AUTH_TYPES)[number]['value'];

export const envConfigSchema = z.object({
  baseUrl: z.string().trim().max(500).catch(''),
  auth: z
    .object({
      type: z.enum(AUTH_TYPES.map((a) => a.value) as [AuthType, ...AuthType[]]).catch('none'),
      headerName: z.string().trim().max(100).catch(''),
      queryName: z.string().trim().max(100).catch(''),
      tokenUrl: z.string().trim().max(500).catch(''),
      scope: z.string().trim().max(500).catch(''),
      audience: z.string().trim().max(500).catch(''),
    })
    .catch({ type: 'none', headerName: '', queryName: '', tokenUrl: '', scope: '', audience: '' }),
  /** En-têtes non secrets (les secrets vont dans les identifiants chiffrés). */
  headers: kv,
});
export type EnvConfig = z.infer<typeof envConfigSchema>;

export const operationConfigSchema = z.object({
  enabled: z.boolean().catch(false),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH']).catch('GET'),
  path: z.string().trim().max(500).catch(''),
  query: kv,
  /** none : sans corps ; json : corps issu des correspondances ; multipart : fichier + champs. */
  bodyMode: z.enum(['none', 'json', 'multipart']).catch('none'),
  fileField: z.string().trim().max(100).catch(''),
  /** En-tête d'idempotence documenté par le partenaire (évite les doublons lors d'une nouvelle tentative). */
  idempotencyHeader: z.string().trim().max(100).catch(''),
  /** Codes HTTP de succès ; vide = 200 à 299. */
  successStatuses: z.array(z.coerce.number().int().min(100).max(599)).catch([]),
  /** Chemin de la liste dans la réponse (opérations « liste »). */
  listPath: z.string().trim().max(200).catch(''),
  /** Champ normalisé → chemin dans la réponse (ou dans chaque élément d'une liste). */
  fields: z.record(z.string(), z.string().max(200)).catch({}),
  /** Garanties : chemin de la liste dans un contrat et correspondance des sous-champs. */
  guaranteesPath: z.string().trim().max(200).catch(''),
  guaranteeFields: z.record(z.string(), z.string().max(200)).catch({}),
  /** Valeurs du champ « kind » désignant une attestation (documents). */
  attestationValues: z.array(z.string().max(100)).catch([]),
});
export type OperationConfig = z.infer<typeof operationConfigSchema>;

export const integrationSchema = z.object({
  operations: z.record(z.string(), operationConfigSchema).catch({}),
});

export const webhookSchema = z.object({
  enabled: z.boolean().catch(false),
  /** header_secret : secret partagé dans un en-tête ; hmac_sha256 : signature du corps. */
  verification: z.enum(['header_secret', 'hmac_sha256']).catch('header_secret'),
  headerName: z.string().trim().max(100).catch(''),
  /** Préfixe éventuel de la signature (ex. « sha256= »). */
  signaturePrefix: z.string().max(40).catch(''),
  /** Chemin, dans le corps reçu, de l'identifiant externe du sinistre concerné. */
  claimIdPath: z.string().trim().max(200).catch(''),
});
export type WebhookConfig = z.infer<typeof webhookSchema>;

export const syncSchema = z.object({
  /** Fréquence (minutes) de synchronisation des sinistres ouverts ; 0 = manuelle uniquement. */
  claimsEveryMinutes: z.coerce.number().int().min(0).max(43200).catch(0),
  /** Fréquence (minutes) de synchronisation des contrats ; 0 = manuelle uniquement. */
  contractsEveryMinutes: z.coerce.number().int().min(0).max(43200).catch(0),
});
export type SyncConfig = z.infer<typeof syncSchema>;

/** Champs d'identifiants possibles selon l'authentification (stockés chiffrés). */
export const CREDENTIAL_FIELDS = [
  { key: 'apiKey', label: 'Clé d’API' },
  { key: 'token', label: 'Jeton' },
  { key: 'username', label: 'Identifiant' },
  { key: 'password', label: 'Mot de passe' },
  { key: 'clientId', label: 'Client ID (OAuth)' },
  { key: 'clientSecret', label: 'Client secret (OAuth)' },
] as const;

/** Partenaire prêt à l'emploi par un connecteur (configuration de l'environnement actif). */
export interface PartnerRuntime {
  id: string;
  name: string;
  connector: string;
  environment: 'sandbox' | 'production';
  env: EnvConfig;
  operations: Record<string, OperationConfig>;
  credentials: Record<string, string>;
}

export type FailureKind = 'unsupported' | 'config' | 'temporary' | 'permanent' | 'uncertain';

export type OpResult<T> =
  | { ok: true; data: T; status?: number; raw?: unknown; request?: Record<string, unknown> }
  | { ok: false; kind: FailureKind; error: string; status?: number; raw?: unknown; request?: Record<string, unknown>; retryAfterMs?: number };

export interface OpInput {
  vars: Record<string, string | null | undefined>;
  body?: Record<string, unknown>;
  file?: { filename: string; contentType: string; data: Buffer; fields?: Record<string, unknown> };
  idempotencyKey?: string | null;
}

export interface ConnectorContext {
  fetchImpl: typeof fetch;
  timeoutMs: number;
}

export interface PartnerConnector {
  key: string;
  label: string;
  description: string;
  /** Fonctionnalités en attente (documentation, identifiants). */
  pending?: string;
  /** La configuration générique (endpoints, opérations) s'applique à ce connecteur. */
  configurable: boolean;
  supports(rt: PartnerRuntime, op: OperationKey): boolean;
  execute(ctx: ConnectorContext, rt: PartnerRuntime, op: OperationKey, input: OpInput): Promise<OpResult<unknown>>;
}

export type ListItem = Record<string, unknown>;
export interface BinaryResult {
  data: Buffer;
  contentType: string;
  filename?: string;
}
