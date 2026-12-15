/**
 * Configuration de l'espace client : droits du back-office, réglages techniques, événements
 * de notification et libellés des états techniques. Fichier pur (testable sans serveur).
 * Les rôles existants sont conservés : l'administrateur a tous les droits, les droits des
 * rôles « éditeur » et « commercial » sont attribués depuis les paramètres (aucun par défaut).
 */
import { z } from 'zod';
import type { Role } from '@/lib/db/schema';

export const EC_PERMISSIONS = [
  { value: 'ec:read', label: 'Consulter les clients, contrats et sinistres' },
  { value: 'ec:clients', label: 'Gérer les comptes clients et entreprises assurées' },
  { value: 'ec:contracts', label: 'Gérer les contrats et documents contractuels' },
  { value: 'ec:claims', label: 'Traiter les sinistres (messages, pièces, statuts, notes)' },
  { value: 'ec:transmit', label: 'Relancer les transmissions et synchronisations' },
  { value: 'ec:questionnaires', label: 'Gérer les questionnaires de déclaration' },
  { value: 'ec:partners', label: 'Gérer les partenaires et leurs connecteurs API' },
  { value: 'ec:notifications', label: 'Gérer les modèles de notification' },
  { value: 'ec:logs', label: 'Consulter les journaux techniques' },
] as const;

export type EcPermission = (typeof EC_PERMISSIONS)[number]['value'];
export const EC_PERMISSION_VALUES = EC_PERMISSIONS.map((p) => p.value) as [EcPermission, ...EcPermission[]];
export type EcRolePermissions = Partial<Record<Exclude<Role, 'admin'>, EcPermission[]>>;

export function canEc(role: Role, permission: EcPermission, grants: EcRolePermissions): boolean {
  if (role === 'admin') return true;
  return (grants[role] ?? []).includes(permission);
}

/* ───────────── Réglages ───────────── */

export const EC_SETTINGS_KEY = 'espace_client';

/** Formats techniques acceptables (l'administrateur choisit parmi eux). */
export const FILE_FORMATS = [
  { mime: 'application/pdf', ext: 'pdf', label: 'PDF' },
  { mime: 'image/jpeg', ext: 'jpg', label: 'JPEG' },
  { mime: 'image/png', ext: 'png', label: 'PNG' },
  { mime: 'image/webp', ext: 'webp', label: 'WebP' },
  { mime: 'image/heic', ext: 'heic', label: 'HEIC (iPhone)' },
  { mime: 'image/heif', ext: 'heif', label: 'HEIF' },
  { mime: 'application/msword', ext: 'doc', label: 'Word (.doc)' },
  { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx', label: 'Word (.docx)' },
  { mime: 'application/vnd.ms-excel', ext: 'xls', label: 'Excel (.xls)' },
  { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx', label: 'Excel (.xlsx)' },
  { mime: 'text/plain', ext: 'txt', label: 'Texte' },
] as const;
export const FILE_MIMES = FILE_FORMATS.map((f) => f.mime) as unknown as [string, ...string[]];

/**
 * Limite technique d'un envoi : le corps d'une requête vers une fonction Vercel est limité à 4,5 Mo.
 * Un fichier plus lourd exigerait un envoi direct vers le stockage (non mis en place).
 */
export const PLATFORM_MAX_UPLOAD_MB = 4;

const perms = z.array(z.enum(EC_PERMISSION_VALUES)).catch([]);

export const ecSettingsSchema = z.object({
  rolePermissions: z.object({ editor: perms.default([]), sales: perms.default([]) }).catch({ editor: [], sales: [] }),
  /** Inscription libre depuis le site : désactivée tant que l'administrateur ne l'active pas. */
  selfSignup: z.boolean().catch(false),
  uploads: z
    .object({
      /** Formats autorisés ; vide = aucun envoi possible tant qu'ils ne sont pas choisis. */
      allowedTypes: z.array(z.enum(FILE_MIMES)).catch([]),
      maxSizeMb: z.coerce.number().min(0.1).max(PLATFORM_MAX_UPLOAD_MB).catch(PLATFORM_MAX_UPLOAD_MB),
      maxFilesPerQuestion: z.coerce.number().int().min(1).max(50).catch(10),
    })
    .catch({ allowedTypes: [], maxSizeMb: PLATFORM_MAX_UPLOAD_MB, maxFilesPerQuestion: 10 }),
  /** Texte de la case de validation finale (saisi par l'administrateur). */
  validationText: z.string().trim().max(2000).catch(''),
  technical: z
    .object({
      /** Durée maximale d'une tranche de traitement de la file (secondes). */
      sliceSeconds: z.coerce.number().int().min(20).max(780).catch(240),
      /** Nouvelles tentatives d'une tâche en erreur temporaire. */
      jobMaxAttempts: z.coerce.number().int().min(1).max(20).catch(5),
      /** Délai d'expiration d'un appel API (secondes). */
      httpTimeoutSeconds: z.coerce.number().int().min(5).max(120).catch(30),
    })
    .catch({ sliceSeconds: 240, jobMaxAttempts: 5, httpTimeoutSeconds: 30 }),
  /** Comptes créés automatiquement à la finalisation d'une demande gagnée. */
  account: z
    .object({
      /** Durée de validité du mot de passe temporaire (heures). */
      tempPasswordHours: z.coerce.number().int().min(1).max(720).catch(72),
    })
    .catch({ tempPasswordHours: 72 }),
});
export type EcSettings = z.infer<typeof ecSettingsSchema>;

export function parseEcSettings(value: unknown): EcSettings {
  return ecSettingsSchema.parse(value ?? {});
}

/* ───────────── Notifications ───────────── */

/** Événements techniques. Les textes par défaut sont neutres : ils n'annoncent aucune décision. */
export const NOTIFICATION_EVENTS = [
  { value: 'account_activated', label: 'Activation du compte', title: 'Votre compte est activé' },
  { value: 'claim_registered', label: 'Déclaration enregistrée', title: 'Votre déclaration {reference} est enregistrée' },
  { value: 'transmission_confirmed', label: 'Transmission confirmée', title: 'Votre déclaration {reference} a été reçue par le partenaire' },
  { value: 'transmission_error', label: 'Erreur de transmission (intervention requise)', title: 'Votre déclaration {reference} est en cours de traitement par le cabinet' },
  { value: 'status_changed', label: 'Changement de statut', title: 'Le statut de votre dossier {reference} a changé' },
  { value: 'new_message', label: 'Nouveau message', title: 'Nouveau message sur votre dossier {reference}' },
  { value: 'document_requested', label: 'Demande de document', title: 'Un document est demandé pour votre dossier {reference}' },
  { value: 'document_received', label: 'Réception d’un document', title: 'Document reçu pour votre dossier {reference}' },
  { value: 'partner_response', label: 'Réponse du partenaire', title: 'Nouvelle information du partenaire sur votre dossier {reference}' },
  { value: 'claim_closed', label: 'Clôture du dossier', title: 'Votre dossier {reference} est clôturé' },
  { value: 'chat_reply', label: 'Réponse d’un conseiller (assistance)', title: 'Un conseiller vous a répondu (conversation {reference})' },
] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number]['value'];

export function renderTemplate(text: string, vars: Record<string, string | null | undefined>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}

/* ───────────── États techniques ───────────── */

export const CLIENT_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  pending: { label: 'En attente d’activation', tone: 'bg-amber-100 text-amber-800' },
  active: { label: 'Actif', tone: 'bg-emerald-100 text-emerald-800' },
  suspended: { label: 'Suspendu', tone: 'bg-red-100 text-red-800' },
};

export const DECLARATION_STATE_LABELS = { draft: 'Brouillon', validated: 'Validée', abandoned: 'Abandonnée' } as const;

export const TRANSMISSION_STATE_LABELS = {
  none: 'Non transmise',
  pending: 'Transmission en attente',
  sending: 'Transmission en cours',
  confirmed: 'Réception confirmée par le partenaire',
  failed: 'Erreur de transmission',
  uncertain: 'Transmission à vérifier',
  manual: 'Traitement par le cabinet',
} as const;

/** Libellé neutre présenté au client tant qu'aucun statut configuré ne s'applique. */
export function clientFacingState(c: { declarationState: string; transmissionState: string; closedAt: Date | null }, clientStatusLabel?: string | null): string {
  if (clientStatusLabel) return clientStatusLabel;
  if (c.closedAt) return 'Clôturé';
  if (c.declarationState === 'draft') return 'Brouillon';
  if (c.declarationState === 'abandoned') return 'Abandonnée';
  switch (c.transmissionState) {
    case 'confirmed':
      return 'Reçue par le partenaire';
    case 'pending':
    case 'sending':
      return 'En cours de transmission';
    default:
      // failed, uncertain, manual, none : le cabinet prend le relais (aucune confirmation annoncée).
      return 'Enregistrée, en cours de traitement par le cabinet';
  }
}

export const FILE_KIND_LABELS = {
  contract_document: 'Document contractuel',
  attestation: 'Attestation',
  claim_document: 'Justificatif',
  claim_photo: 'Photographie',
  message_attachment: 'Pièce jointe',
  other: 'Document',
} as const;

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} Ko`;
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
}

/** Référence lisible d'un sinistre : SIN-AAAA-XXXXXX (sans caractère ambigu). */
export function makeClaimReference(now = new Date(), rand: () => number = Math.random): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += alphabet[Math.floor(rand() * alphabet.length)];
  return `SIN-${now.getUTCFullYear()}-${s}`;
}
