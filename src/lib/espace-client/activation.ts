/**
 * Finalisation d'une demande gagnée et activation de l'espace client : règles pures
 * (testables sans serveur). Indépendant du fournisseur d'assurance : le partenaire est
 * facultatif et l'assureur est saisi tel qu'il figure au contrat.
 */
import { randomInt } from 'node:crypto';

/** Conditions attestées par le cabinet avant le passage définitif à « Gagné ». */
export const FINALIZATION_CHECKS = [
  { key: 'complete', label: 'Dossier complet' },
  { key: 'documents', label: 'Documents obligatoires réceptionnés' },
  { key: 'signed', label: 'Contrat signé par le client' },
  { key: 'partnerAccepted', label: 'Contrat accepté et validé par le grossiste ou l’assureur' },
] as const;
export type FinalizationKey = (typeof FINALIZATION_CHECKS)[number]['key'];

export interface FinalizationInput {
  checks: Partial<Record<FinalizationKey, boolean>>;
  /** Références définitives du contrat. */
  contractNumber: string;
  insurerName: string;
  effectiveDate: string | null;
  clientEmail: string;
  clientFirstName: string;
  clientLastName: string;
  companyName: string;
}

/** Pièces suivies sur la demande (table lead_documents) : toutes doivent être reçues. */
export interface LeadDocumentState {
  kind: string;
  status: string;
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Liste des conditions manquantes ; vide = la demande peut passer définitivement à « Gagné ». */
export function missingFinalization(input: FinalizationInput, docs: LeadDocumentState[] = []): string[] {
  const missing: string[] = FINALIZATION_CHECKS.filter((c) => !input.checks[c.key]).map((c) => c.label);
  const pending = docs.filter((d) => d.status !== 'received');
  if (pending.length) missing.push(`Pièces non reçues : ${pending.map((d) => d.kind).join(', ')}`);
  if (!input.contractNumber.trim()) missing.push('Numéro définitif du contrat');
  if (!input.insurerName.trim()) missing.push('Assureur ou fournisseur du contrat');
  if (!input.effectiveDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveDate)) missing.push('Date d’effet du contrat');
  if (!EMAIL_RE.test(input.clientEmail.trim())) missing.push('Adresse e-mail du client');
  if (!input.clientFirstName.trim() || !input.clientLastName.trim()) missing.push('Prénom et nom du client');
  if (!input.companyName.trim()) missing.push('Raison sociale de l’entreprise assurée');
  return missing;
}

/** Alphabet sans caractères ambigus (0/O, 1/l/I). */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/**
 * Mot de passe temporaire : 16 caractères tirés par un générateur cryptographique
 * (≈ 93 bits), présentés en 4 groupes pour faciliter la saisie. Jamais stocké en clair.
 */
export function generateTempPassword(): string {
  const chars = Array.from({ length: 16 }, () => ALPHABET[randomInt(ALPHABET.length)]);
  return [0, 4, 8, 12].map((i) => chars.slice(i, i + 4).join('')).join('-');
}

const norm = (v: string | null | undefined) =>
  (v ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

/**
 * Un compte existant avec la même adresse n'est rattaché automatiquement que si une seconde
 * donnée concorde : même entreprise assurée (SIREN) ou mêmes prénom et nom. L'adresse seule
 * ne suffit jamais ; à défaut, le cabinet confirme l'identité.
 */
export function identityMatches(
  account: { firstName: string | null; lastName: string | null; companySirens: string[] },
  candidate: { firstName: string; lastName: string; siren: string | null },
): boolean {
  if (candidate.siren && account.companySirens.includes(candidate.siren)) return true;
  const sameName = norm(account.firstName) !== '' && norm(account.firstName) === norm(candidate.firstName) && norm(account.lastName) === norm(candidate.lastName);
  return sameName;
}

/* ───────────── E-mails de compte (modèles administrables) ───────────── */

export const ACCOUNT_EMAILS = [
  {
    event: 'account_welcome',
    label: 'Bienvenue (création du compte)',
    subject: 'Bienvenue – Votre contrat d’assurance et votre espace client',
    body: [
      'Bonjour {prenom},',
      '',
      'Nous vous confirmons que votre contrat d’assurance a été finalisé et validé par notre partenaire assureur.',
      '',
      'Votre espace client personnel est désormais disponible.',
      '',
      'Vous pourrez notamment y retrouver vos contrats, consulter vos documents, effectuer vos démarches et déclarer un sinistre.',
      '',
      'Vos informations de connexion :',
      '- Adresse de votre espace client : {url}',
      '- Identifiant : {email}',
      '- Mot de passe temporaire : {mot_de_passe}',
      '',
      'Pour des raisons de sécurité, vous devrez obligatoirement modifier votre mot de passe lors de votre première connexion. Ce mot de passe temporaire est valable {validite}.',
      '',
      'Nous vous remercions pour votre confiance.',
      '',
      'Cordialement,',
      '',
      'L’équipe {nom_commercial}',
    ].join('\n'),
    required: ['{url}', '{email}', '{mot_de_passe}'],
  },
  {
    event: 'account_reset',
    label: 'Réinitialisation de l’accès par le cabinet',
    subject: 'Votre nouvel accès à l’espace client',
    body: [
      'Bonjour {prenom},',
      '',
      'Le cabinet a réinitialisé l’accès à votre espace client.',
      '',
      '- Adresse de votre espace client : {url}',
      '- Identifiant : {email}',
      '- Mot de passe temporaire : {mot_de_passe}',
      '',
      'Vous devrez choisir un nouveau mot de passe lors de votre prochaine connexion. Ce mot de passe temporaire est valable {validite}.',
      '',
      'Si vous n’êtes pas à l’origine de cette demande, contactez-nous.',
      '',
      'Cordialement,',
      '',
      'L’équipe {nom_commercial}',
    ].join('\n'),
    required: ['{url}', '{email}', '{mot_de_passe}'],
  },
  {
    event: 'contract_added',
    label: 'Nouveau contrat (client déjà inscrit)',
    subject: 'Confirmation de souscription – Votre nouveau contrat',
    body: [
      'Bonjour {prenom},',
      '',
      'Nous vous confirmons que votre contrat {contrat} auprès de {assureur} a été finalisé et validé.',
      '',
      'Il est disponible dès maintenant dans votre espace client, avec vos autres contrats : {url}',
      '',
      'Vos identifiants de connexion restent inchangés.',
      '',
      'Nous vous remercions pour votre confiance.',
      '',
      'Cordialement,',
      '',
      'L’équipe {nom_commercial}',
    ].join('\n'),
    required: ['{url}'],
  },
] as const;
export type AccountEmailEvent = (typeof ACCOUNT_EMAILS)[number]['event'];
export const ACCOUNT_EMAIL_VARIABLES = ['{prenom}', '{nom}', '{email}', '{url}', '{mot_de_passe}', '{validite}', '{contrat}', '{assureur}', '{nom_commercial}'];

/** Variables manquantes indispensables dans un modèle saisi par l'administrateur. */
export function missingRequiredVariables(event: AccountEmailEvent, body: string): string[] {
  const def = ACCOUNT_EMAILS.find((e) => e.event === event)!;
  return def.required.filter((v) => !body.includes(v));
}

export function formatValidity(hours: number): string {
  if (hours % 24 === 0) return hours === 24 ? '24 heures' : `${hours / 24} jours`;
  return `${hours} heures`;
}

/** Statut lisible du compte pour le back-office. */
export function accountStateLabel(a: { status: string; mustChangePassword: boolean; tempPasswordExpiresAt: Date | null; firstLoginAt: Date | null }, now = new Date()): { label: string; tone: string } {
  if (a.status === 'suspended') return { label: 'Suspendu', tone: 'bg-red-100 text-red-800' };
  if (a.status === 'pending') return { label: 'En attente d’activation', tone: 'bg-amber-100 text-amber-800' };
  if (a.mustChangePassword) {
    if (a.tempPasswordExpiresAt && a.tempPasswordExpiresAt < now) return { label: 'Mot de passe temporaire expiré', tone: 'bg-red-100 text-red-800' };
    return { label: a.firstLoginAt ? 'Changement de mot de passe en attente' : 'Invitation envoyée, première connexion en attente', tone: 'bg-amber-100 text-amber-800' };
  }
  return { label: 'Actif', tone: 'bg-emerald-100 text-emerald-800' };
}

export const EMAIL_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  none: { label: 'Aucun envoi', tone: 'bg-slate-100 text-slate-700' },
  pending: { label: 'En attente', tone: 'bg-slate-100 text-slate-700' },
  sending: { label: 'Envoi en cours', tone: 'bg-sky-100 text-sky-800' },
  sent: { label: 'Envoyé', tone: 'bg-emerald-100 text-emerald-800' },
  failed: { label: 'Échec d’envoi', tone: 'bg-red-100 text-red-800' },
  not_configured: { label: 'Envoi d’e-mails non configuré', tone: 'bg-amber-100 text-amber-800' },
};
