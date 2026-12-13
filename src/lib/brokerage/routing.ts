import type { Lead } from '@/lib/db/schema';

/** Résultat d'une évaluation d'éligibilité par un partenaire (module futur). */
export interface RoutingDecision {
  partnerId: string;
  eligible: boolean | 'unknown';
  reasons: string[];
}

/**
 * Contrat du futur moteur d'orientation. Il évaluera les règles déclaratives
 * de chaque partenaire actif (table `partners`) sur les données du prospect.
 * Volontairement non implémenté : aucune règle n'est inventée.
 */
export interface LeadRouter {
  evaluate(lead: Lead): Promise<RoutingDecision[]>;
}
