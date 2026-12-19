/**
 * Interface commune des fournisseurs d'envoi. Le moteur de campagnes ne connaît que cette
 * interface : ajouter un prestataire revient à écrire un adaptateur et à l'enregistrer.
 */

export interface OutgoingEmail {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
  tags: { name: string; value: string }[];
}

export type SendResult =
  /** Accepté par l'API : cela ne signifie pas que le message est arrivé dans la boîte. */
  | { kind: 'accepted'; providerMessageId: string; usage?: { daily?: number; monthly?: number } }
  /** Trop de requêtes par seconde : réessayer après le délai, sans compter de tentative. */
  | { kind: 'rate_limited'; retryAfterSec: number; message: string }
  /** Quota du compte atteint chez le fournisseur. */
  | { kind: 'quota_exceeded'; scope: 'daily' | 'monthly'; message: string }
  /** Clé invalide, domaine non vérifié, compte suspendu… : la campagne est suspendue. */
  | { kind: 'config_error'; message: string }
  /** Refus propre à ce message (destinataire, contenu) : échec définitif, rien n'a été envoyé. */
  | { kind: 'rejected'; message: string }
  /**
   * Erreur temporaire. `ambiguous` : le fournisseur a peut-être accepté le message (délai dépassé,
   * erreur 5xx) ; une nouvelle tentative n'est sûre qu'avec la même clé d'idempotence.
   */
  | { kind: 'temporary'; message: string; ambiguous: boolean };

export type NormalizedEventType = 'sent' | 'delivered' | 'delayed' | 'bounced' | 'complained' | 'failed' | 'suppressed' | 'opened' | 'clicked' | 'other';

export interface NormalizedEvent {
  eventId: string;
  type: NormalizedEventType;
  rawType: string;
  providerMessageId: string | null;
  occurredAt: Date | null;
  /** Rejet définitif (false pour un rejet temporaire signalé comme tel). */
  permanent: boolean;
  detail: string;
}

export interface ProviderInfo {
  key: string;
  label: string;
  /**
   * Le fournisseur exige le consentement explicite de chaque destinataire (Resend interdit la
   * prospection à froid). Un fournisseur autorisant contractuellement la prospection B2B pourra
   * accepter l'intérêt légitime.
   */
  requiresExplicitOptIn: boolean;
  /** Fuseau des quotas du fournisseur. */
  quotaTimeZone: string;
  /** Envoi réel (false : simulation, aucun e-mail ne sort). */
  real: boolean;
  /** Requêtes par seconde à ne pas dépasser. */
  maxRequestsPerSecond: number;
}

export interface EmailProvider extends ProviderInfo {
  send(email: OutgoingEmail, idempotencyKey: string): Promise<SendResult>;
  testConnection(opts: { domain?: string }): Promise<{ ok: boolean; message: string }>;
  verifyWebhook(rawBody: string, headers: Headers, nowSec?: number): boolean;
  parseWebhook(rawBody: string, headers: Headers): NormalizedEvent | null;
}
