/**
 * Adaptateur dédié Kobalt Assurances — EN ATTENTE DE DOCUMENTATION.
 *
 * Aucune documentation technique publique de l'API Kobalt n'a été trouvée et aucune n'a encore
 * été fournie : ni URL, ni authentification, ni endpoint, ni format de réponse ne sont connus.
 * Conformément au cahier des charges, rien n'est supposé : cet adaptateur ne déclare aucune
 * capacité et toute opération renvoie « non disponible ».
 *
 * Deux voies d'intégration, selon la documentation qui sera fournie :
 *  1. si l'API est un REST/JSON classique, créer le partenaire avec le connecteur
 *     « API HTTP/JSON configurable » et saisir les opérations depuis le back-office ;
 *  2. si elle exige une logique particulière (signature, format propriétaire, flux de
 *     documents spécifique), implémenter ici `execute` pour chaque opération documentée,
 *     puis déclarer les capacités correspondantes dans `SUPPORTED`.
 * Points à confirmer avec la documentation : voir docs/espace-client.md (« Kobalt »).
 */
import type { OperationKey, PartnerConnector } from './types';

/** Opérations effectivement implémentées et testées (aucune à ce jour). */
const SUPPORTED: OperationKey[] = [];

export const kobaltConnector: PartnerConnector = {
  key: 'kobalt',
  label: 'Kobalt Assurances (adaptateur dédié)',
  description: 'Adaptateur réservé à une intégration Kobalt nécessitant une logique spécifique.',
  pending:
    'En attente de la documentation technique officielle et des accès (Sandbox et Production). Aucune opération n’est disponible : les déclarations rattachées à ce partenaire sont traitées par le cabinet.',
  configurable: false,
  supports: (_rt, op) => SUPPORTED.includes(op),
  execute: async () => ({ ok: false, kind: 'unsupported', error: 'Intégration Kobalt en attente de documentation : opération indisponible.' }),
};
