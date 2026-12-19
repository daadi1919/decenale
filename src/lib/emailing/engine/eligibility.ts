/**
 * Éligibilité d'un destinataire, vérifiée à la constitution de l'audience puis à nouveau
 * immédiatement avant chaque envoi. Fichier pur.
 */
import { isValidEmail } from '../text';

export type IneligibleReason = 'deleted' | 'no_email' | 'invalid_email' | 'suppressed' | 'status' | 'refused' | 'no_consent' | 'no_proof' | 'recent';

export const INELIGIBLE_LABELS: Record<IneligibleReason, string> = {
  deleted: 'Contact supprimé',
  no_email: 'Sans adresse e-mail',
  invalid_email: 'Adresse e-mail invalide',
  suppressed: 'Adresse dans la liste d’exclusion',
  status: 'Contact désinscrit, rejeté ou exclu',
  refused: 'Opposition enregistrée',
  no_consent: 'Autorisation de communication absente (exigée par le fournisseur)',
  no_proof: 'Justificatif de l’autorisation manquant',
  recent: 'Délai minimal entre deux communications non écoulé',
};

export interface EligibilityContact {
  status: string;
  consentStatus: string;
  consentProof: string | null;
  emailNormalized: string | null;
  lastSentAt: Date | null;
}

export type Eligibility = { ok: true } | { ok: false; reason: IneligibleReason; retryAt?: Date };

export function checkEligibility(input: { contact: EligibilityContact | null; suppressed: boolean; requiresOptIn: boolean; minDaysBetween: number; now: Date; ignoreRecent?: boolean }): Eligibility {
  const c = input.contact;
  if (!c) return { ok: false, reason: 'deleted' };
  if (!c.emailNormalized) return { ok: false, reason: 'no_email' };
  if (!isValidEmail(c.emailNormalized)) return { ok: false, reason: 'invalid_email' };
  if (input.suppressed) return { ok: false, reason: 'suppressed' };
  if (c.status !== 'active') return { ok: false, reason: 'status' };
  if (c.consentStatus === 'refused') return { ok: false, reason: 'refused' };
  if (input.requiresOptIn) {
    // Resend : consentement explicite et justifié, sans exception (pas de prospection à froid).
    if (c.consentStatus !== 'opt_in') return { ok: false, reason: 'no_consent' };
    if (!c.consentProof?.trim()) return { ok: false, reason: 'no_proof' };
  } else if (c.consentStatus !== 'opt_in' && c.consentStatus !== 'legitimate_interest') return { ok: false, reason: 'no_consent' };
  if (!input.ignoreRecent && input.minDaysBetween > 0 && c.lastSentAt) {
    const retryAt = new Date(c.lastSentAt.getTime() + input.minDaysBetween * 86400000);
    if (retryAt > input.now) return { ok: false, reason: 'recent', retryAt };
  }
  return { ok: true };
}
