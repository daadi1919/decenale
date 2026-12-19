/**
 * Emailing & Prospection : droits, statuts, champs des contacts et réglages administrables.
 * Fichier pur (aucun accès serveur), testable directement.
 */
import { z } from 'zod';
import type { Role } from '@/lib/db/schema';

/* ───────────── Droits ───────────── */

export const MAIL_PERMISSIONS = [
  { value: 'mail:read', label: 'Consulter le tableau de bord, les campagnes et l’historique des envois' },
  { value: 'mail:contacts', label: 'Gérer les contacts, les listes et les importations' },
  { value: 'mail:export', label: 'Exporter les contacts' },
  { value: 'mail:templates', label: 'Gérer les modèles d’e-mails' },
  { value: 'mail:campaigns', label: 'Créer et modifier les campagnes' },
  { value: 'mail:send', label: 'Activer, suspendre les campagnes et envoyer des e-mails de test' },
  { value: 'mail:suppressions', label: 'Gérer la liste d’exclusion' },
  { value: 'mail:settings', label: 'Modifier la configuration (hors clés API, réservées aux administrateurs)' },
] as const;
export type MailPermission = (typeof MAIL_PERMISSIONS)[number]['value'];
export const MAIL_PERMISSION_VALUES = MAIL_PERMISSIONS.map((p) => p.value) as [MailPermission, ...MailPermission[]];
export type MailRolePermissions = Partial<Record<Exclude<Role, 'admin'>, MailPermission[]>>;

/** L'administrateur a tous les droits ; les autres rôles n'ont que ceux accordés dans la configuration. */
export function canMail(role: Role, permission: MailPermission, grants: MailRolePermissions): boolean {
  if (role === 'admin') return true;
  return (grants[role] ?? []).includes(permission);
}

/** Clés API et secrets : administrateurs uniquement, quels que soient les droits accordés. */
export const canManageSecrets = (role: Role) => role === 'admin';

/* ───────────── Statuts ───────────── */

export const CAMPAIGN_STATUSES = [
  { value: 'draft', label: 'Brouillon', tone: 'bg-slate-100 text-slate-700' },
  { value: 'scheduled', label: 'Programmée', tone: 'bg-indigo-100 text-indigo-800' },
  { value: 'active', label: 'Active', tone: 'bg-emerald-100 text-emerald-800' },
  { value: 'paused', label: 'En pause', tone: 'bg-amber-100 text-amber-800' },
  { value: 'waiting_quota', label: 'En attente du prochain quota', tone: 'bg-sky text-navy' },
  { value: 'completed', label: 'Terminée', tone: 'bg-emerald-50 text-ok' },
  { value: 'cancelled', label: 'Annulée', tone: 'bg-slate-100 text-slate-500' },
  { value: 'error', label: 'En erreur', tone: 'bg-red-100 text-red-800' },
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number]['value'];
export const campaignStatusInfo = (s: string) => CAMPAIGN_STATUSES.find((x) => x.value === s) ?? CAMPAIGN_STATUSES[0];

/** Transitions manuelles autorisées (le moteur gère aussi active ⇄ waiting_quota, → completed, → error). */
export const CAMPAIGN_ACTIONS = {
  activate: ['draft'],
  pause: ['scheduled', 'active', 'waiting_quota'],
  resume: ['paused', 'error'],
  cancel: ['draft', 'scheduled', 'active', 'paused', 'waiting_quota', 'error'],
  archive: ['draft', 'completed', 'cancelled'],
  edit: ['draft', 'paused', 'scheduled', 'waiting_quota', 'error'],
} as const satisfies Record<string, readonly CampaignStatus[]>;
export const canCampaign = (action: keyof typeof CAMPAIGN_ACTIONS, status: string) => (CAMPAIGN_ACTIONS[action] as readonly string[]).includes(status);

export const MESSAGE_STATUSES = [
  { value: 'pending', label: 'En attente', tone: 'bg-slate-100 text-slate-700' },
  { value: 'processing', label: 'En cours de traitement', tone: 'bg-indigo-100 text-indigo-800' },
  { value: 'accepted', label: 'Accepté par le fournisseur', tone: 'bg-sky text-navy' },
  { value: 'delivered', label: 'Distribué', tone: 'bg-emerald-100 text-emerald-800' },
  { value: 'delayed', label: 'Distribution retardée', tone: 'bg-amber-100 text-amber-800' },
  { value: 'bounced', label: 'Rejeté', tone: 'bg-red-100 text-red-800' },
  { value: 'failed', label: 'Échec', tone: 'bg-red-100 text-red-800' },
  { value: 'complained', label: 'Signalé comme spam', tone: 'bg-red-200 text-red-900' },
  { value: 'unsubscribed', label: 'Désinscrit', tone: 'bg-slate-200 text-slate-700' },
  { value: 'cancelled', label: 'Annulé', tone: 'bg-slate-100 text-slate-500' },
  { value: 'uncertain', label: 'Acceptation incertaine (à vérifier)', tone: 'bg-orange-100 text-orange-800' },
] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number]['value'];
export const MESSAGE_STATUS_VALUES = MESSAGE_STATUSES.map((s) => s.value) as [MessageStatus, ...MessageStatus[]];
export const messageStatusInfo = (s: string) => MESSAGE_STATUSES.find((x) => x.value === s) ?? MESSAGE_STATUSES[0];
/** Messages acceptés par le fournisseur (quel que soit le suivi ensuite). */
export const SENT_STATUSES: MessageStatus[] = ['accepted', 'delivered', 'delayed', 'bounced', 'complained'];

/**
 * Ordre de progression : un événement de fournisseur ne fait jamais régresser un message
 * (un « envoyé » reçu après un « distribué » est ignoré). Les statuts négatifs définitifs priment.
 */
export const MESSAGE_RANK: Record<string, number> = { pending: 0, processing: 1, uncertain: 1, accepted: 2, delayed: 3, delivered: 4, failed: 5, bounced: 6, complained: 7 };
export function nextMessageStatus(current: string, incoming: string): string {
  return (MESSAGE_RANK[incoming] ?? -1) > (MESSAGE_RANK[current] ?? -1) ? incoming : current;
}

export const CONTACT_STATUSES = [
  { value: 'active', label: 'Actif', tone: 'bg-emerald-100 text-emerald-800' },
  { value: 'unsubscribed', label: 'Désinscrit', tone: 'bg-slate-200 text-slate-700' },
  { value: 'bounced', label: 'Adresse rejetée', tone: 'bg-red-100 text-red-800' },
  { value: 'complained', label: 'Plainte pour spam', tone: 'bg-red-200 text-red-900' },
  { value: 'excluded', label: 'Exclu', tone: 'bg-slate-200 text-slate-700' },
  { value: 'invalid', label: 'Adresse invalide', tone: 'bg-orange-100 text-orange-800' },
] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number]['value'];
export const CONTACT_STATUS_VALUES = CONTACT_STATUSES.map((s) => s.value) as [ContactStatus, ...ContactStatus[]];
export const contactStatusInfo = (s: string) => CONTACT_STATUSES.find((x) => x.value === s) ?? CONTACT_STATUSES[0];
/** Statuts qu'aucune importation ni modification ne peut lever automatiquement. */
export const LOCKED_CONTACT_STATUSES: string[] = ['unsubscribed', 'bounced', 'complained'];

export const CONSENT_STATUSES = [
  { value: 'unknown', label: 'Non renseignée', tone: 'bg-slate-100 text-slate-600' },
  { value: 'opt_in', label: 'Consentement explicite', tone: 'bg-emerald-100 text-emerald-800' },
  { value: 'legitimate_interest', label: 'Intérêt légitime B2B (sans consentement)', tone: 'bg-amber-100 text-amber-800' },
  { value: 'refused', label: 'Refus / opposition', tone: 'bg-red-100 text-red-800' },
] as const;
export type ConsentStatus = (typeof CONSENT_STATUSES)[number]['value'];
export const CONSENT_VALUES = CONSENT_STATUSES.map((s) => s.value) as [ConsentStatus, ...ConsentStatus[]];
export const consentInfo = (s: string) => CONSENT_STATUSES.find((x) => x.value === s) ?? CONSENT_STATUSES[0];

export const SUPPRESSION_REASONS = [
  { value: 'unsubscribed', label: 'Désinscription' },
  { value: 'bounced', label: 'Rejet définitif' },
  { value: 'complained', label: 'Plainte pour spam' },
  { value: 'opposition', label: 'Opposition' },
  { value: 'provider', label: 'Exclusion signalée par le fournisseur' },
  { value: 'manual', label: 'Exclusion manuelle' },
] as const;
export const suppressionLabel = (r: string) => SUPPRESSION_REASONS.find((x) => x.value === r)?.label ?? r;

/* ───────────── Champs des contacts ───────────── */

export interface ContactFieldDef {
  key: string;
  label: string;
  /** Variable utilisable dans les modèles. */
  variable?: string;
  aliases: string[];
}

/** Champs standard ; les en-têtes des fichiers sont comparés aux alias après normalisation. */
export const CONTACT_FIELDS: ContactFieldDef[] = [
  { key: 'civility', label: 'Civilité', variable: 'civilite', aliases: ['civilite', 'civ', 'titre', 'title', 'salutation', 'genre', 'mr mme'] },
  { key: 'lastName', label: 'Nom', variable: 'nom', aliases: ['nom', 'last name', 'lastname', 'nom de famille', 'surname', 'family name', 'nom contact', 'nom dirigeant'] },
  { key: 'firstName', label: 'Prénom', variable: 'prenom', aliases: ['prenom', 'first name', 'firstname', 'given name', 'prenom contact', 'prenom dirigeant'] },
  { key: 'fullName', label: 'Nom complet (prénom et nom)', aliases: ['nom complet', 'full name', 'fullname', 'contact', 'nom prenom', 'prenom nom', 'dirigeant', 'interlocuteur'] },
  {
    key: 'companyName',
    label: 'Raison sociale',
    variable: 'raison_sociale',
    aliases: ['raison sociale', 'societe', 'entreprise', 'company', 'company name', 'denomination', 'organisation', 'organization', 'nom entreprise', 'nom societe', 'denomination sociale', 'etablissement'],
  },
  { key: 'commercialName', label: 'Nom commercial', variable: 'nom_commercial', aliases: ['nom commercial', 'enseigne', 'trade name', 'marque', 'brand'] },
  { key: 'jobTitle', label: 'Fonction', variable: 'fonction', aliases: ['fonction', 'poste', 'job title', 'job', 'role', 'qualite', 'position'] },
  { key: 'email', label: 'Adresse e-mail', variable: 'email', aliases: ['email', 'e mail', 'mail', 'courriel', 'adresse email', 'adresse e mail', 'adresse mail', 'email address', 'e mail address', 'mel'] },
  { key: 'phone', label: 'Téléphone', variable: 'telephone', aliases: ['telephone', 'tel', 'phone', 'tel fixe', 'telephone fixe', 'numero', 'numero de telephone', 'phone number', 'portable', 'mobile', 'gsm', 'tel portable'] },
  { key: 'siren', label: 'SIREN', variable: 'siren', aliases: ['siren', 'numero siren', 'n siren'] },
  { key: 'siret', label: 'SIRET', variable: 'siret', aliases: ['siret', 'numero siret', 'n siret', 'siret siege'] },
  { key: 'nafCode', label: 'Code NAF / APE', variable: 'code_naf', aliases: ['naf', 'code naf', 'ape', 'code ape', 'naf ape', 'code naf ape', 'activite principale code'] },
  { key: 'activity', label: 'Activité', variable: 'activite', aliases: ['activite', 'activity', 'metier', 'secteur', 'secteur d activite', 'libelle naf', 'libelle ape', 'corps de metier', 'specialite'] },
  { key: 'address', label: 'Adresse', variable: 'adresse', aliases: ['adresse', 'address', 'rue', 'adresse postale', 'street', 'voie', 'adresse 1', 'adresse ligne 1'] },
  { key: 'postalCode', label: 'Code postal', variable: 'code_postal', aliases: ['code postal', 'cp', 'zip', 'zip code', 'postal code', 'postcode'] },
  { key: 'city', label: 'Ville', variable: 'ville', aliases: ['ville', 'city', 'commune', 'localite', 'town'] },
  { key: 'department', label: 'Département', variable: 'departement', aliases: ['departement', 'dept', 'dep', 'department', 'num departement'] },
  { key: 'website', label: 'Site Internet', variable: 'site_internet', aliases: ['site', 'site internet', 'site web', 'website', 'web', 'url'] },
  { key: 'source', label: 'Source du contact', aliases: ['source', 'origine', 'provenance', 'source du contact'] },
  { key: 'collectedAt', label: 'Date de collecte', aliases: ['date de collecte', 'date collecte', 'collecte le', 'collected at', 'date ajout', 'date d ajout'] },
  { key: 'consentStatus', label: 'Autorisation de communication', aliases: ['consentement', 'opt in', 'optin', 'autorisation', 'accord', 'consent', 'newsletter'] },
  { key: 'consentProof', label: 'Justificatif de l’autorisation', aliases: ['justificatif', 'preuve consentement', 'preuve', 'consent proof'] },
  { key: 'tags', label: 'Tags (séparés par des virgules)', aliases: ['tags', 'tag', 'etiquettes', 'labels', 'mots cles'] },
  { key: 'notes', label: 'Notes', aliases: ['notes', 'note', 'commentaire', 'commentaires', 'remarques', 'observations'] },
];
export const contactFieldLabel = (key: string, custom: { key: string; label: string }[] = []) =>
  key.startsWith('custom:') ? (custom.find((c) => `custom:${c.key}` === key)?.label ?? key.slice(7)) : (CONTACT_FIELDS.find((f) => f.key === key)?.label ?? key);

/** Variables système disponibles dans tous les modèles (en plus des champs et champs personnalisés). */
export const SYSTEM_VARIABLES = [
  { key: 'lien_devis', label: 'Lien vers la demande de devis' },
  { key: 'lien_desinscription', label: 'Lien de désinscription (obligatoire)' },
  { key: 'signature', label: 'Signature par défaut' },
  { key: 'entreprise_expeditrice', label: 'Nom de l’entreprise expéditrice' },
  { key: 'adresse_legale', label: 'Adresse légale de l’expéditeur' },
] as const;

export const TEMPLATE_STATUSES = [
  { value: 'draft', label: 'Brouillon', tone: 'bg-slate-100 text-slate-700' },
  { value: 'active', label: 'Actif', tone: 'bg-emerald-100 text-emerald-800' },
  { value: 'inactive', label: 'Inactif', tone: 'bg-slate-200 text-slate-500' },
] as const;
export const templateStatusInfo = (s: string) => TEMPLATE_STATUSES.find((x) => x.value === s) ?? TEMPLATE_STATUSES[0];

export const WEEKDAYS = [
  { value: 1, label: 'Lundi', short: 'Lun' },
  { value: 2, label: 'Mardi', short: 'Mar' },
  { value: 3, label: 'Mercredi', short: 'Mer' },
  { value: 4, label: 'Jeudi', short: 'Jeu' },
  { value: 5, label: 'Vendredi', short: 'Ven' },
  { value: 6, label: 'Samedi', short: 'Sam' },
  { value: 7, label: 'Dimanche', short: 'Dim' },
] as const;

/* ───────────── Réglages (table settings, clé « emailing ») ───────────── */

const perms = z.array(z.enum(MAIL_PERMISSION_VALUES)).catch([]);
const hhmm = (d: string) => z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).catch(d);
const validTz = (tz: string) => {
  try {
    new Intl.DateTimeFormat('fr-FR', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export const SENDING_DEFAULTS = {
  dailyLimit: 100,
  monthlyLimit: 3000,
  days: [1, 2, 3, 4, 5],
  start: '09:00',
  end: '18:00',
  timezone: 'Europe/Paris',
  maxAttempts: 3,
  retryMinutes: 30,
  minDaysBetween: 7,
  reservedForOtherSends: 0,
  spread: true,
  trackOpens: false,
  trackClicks: false,
};
/** Signature proposée tant qu'aucune n'a été enregistrée dans la configuration. */
export const DEFAULT_SIGNATURE = 'MisterDécennale — Assurance décennale\nwww.misterdecennale.fr';
const GENERAL_DEFAULTS = { signature: DEFAULT_SIGNATURE, companyName: '', companyContact: '', legalAddress: '', siteUrl: '', unsubscribeUrl: '', quoteUrl: '', testRecipients: '', fallbacks: {} as Record<string, string> };

export const mailSettingsSchema = z.object({
  /** Module désactivé par défaut : aucun envoi tant qu'il n'est pas activé explicitement. */
  enabled: z.boolean().catch(false),
  activeProvider: z.string().trim().max(40).catch('resend'),
  rolePermissions: z.object({ editor: perms.default([]), sales: perms.default([]) }).catch({ editor: [], sales: [] }),
  sending: z
    .object({
      /** Plafond global, toutes campagnes confondues, sur le jour du fuseau métier. */
      dailyLimit: z.coerce.number().int().min(0).max(100000).catch(SENDING_DEFAULTS.dailyLimit),
      monthlyLimit: z.coerce.number().int().min(0).max(10000000).catch(SENDING_DEFAULTS.monthlyLimit),
      days: z.array(z.coerce.number().int().min(1).max(7)).catch(SENDING_DEFAULTS.days),
      start: hhmm(SENDING_DEFAULTS.start),
      end: hhmm(SENDING_DEFAULTS.end),
      timezone: z.string().refine(validTz).catch(SENDING_DEFAULTS.timezone),
      maxAttempts: z.coerce.number().int().min(1).max(10).catch(SENDING_DEFAULTS.maxAttempts),
      retryMinutes: z.coerce.number().int().min(1).max(720).catch(SENDING_DEFAULTS.retryMinutes),
      minDaysBetween: z.coerce.number().int().min(0).max(365).catch(SENDING_DEFAULTS.minDaysBetween),
      /** Envois quotidiens réservés aux autres usages du même compte fournisseur (notifications, etc.). */
      reservedForOtherSends: z.coerce.number().int().min(0).max(100000).catch(0),
      /** Répartir progressivement les envois sur la plage horaire. */
      spread: z.boolean().catch(true),
      trackOpens: z.boolean().catch(false),
      trackClicks: z.boolean().catch(false),
    })
    .catch(SENDING_DEFAULTS),
  general: z
    .object({
      signature: z.string().max(5000).catch(DEFAULT_SIGNATURE),
      companyName: z.string().trim().max(200).catch(''),
      companyContact: z.string().max(1000).catch(''),
      legalAddress: z.string().max(1000).catch(''),
      siteUrl: z.string().trim().max(300).catch(''),
      /** Base de l'URL de désinscription (par défaut : URL du site + /desinscription). */
      unsubscribeUrl: z.string().trim().max(300).catch(''),
      quoteUrl: z.string().trim().max(300).catch(''),
      /** Adresses autorisées à recevoir les e-mails de test (séparées par des virgules). */
      testRecipients: z.string().max(2000).catch(''),
      /** Valeurs de remplacement par variable (ex. « prenom » → « Madame, Monsieur »). */
      fallbacks: z.record(z.string(), z.string().max(300)).catch({}),
    })
    .catch(GENERAL_DEFAULTS),
});
export type MailSettings = z.infer<typeof mailSettingsSchema>;
export const MAIL_SETTINGS_KEY = 'emailing';
export const parseMailSettings = (value: unknown): MailSettings => mailSettingsSchema.parse(value ?? {});
