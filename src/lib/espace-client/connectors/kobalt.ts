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
    'Un jeton seul ne suffit pas à configurer l’intégration : il faut aussi l’URL de l’API, le mode d’authentification et la documentation des opérations. Si Kobalt vous a fourni une API REST/JSON documentée, choisissez le connecteur « API HTTP/JSON configurable », puis saisissez le jeton dans l’environnement concerné, rubrique « Identifiants ». Ne placez jamais le jeton dans les notes ou les en-têtes non secrets.',
  configurable: false,
  supports: (_rt, op) => SUPPORTED.includes(op),
  execute: async () => ({ ok: false, kind: 'unsupported', error: 'Intégration Kobalt en attente de documentation : opération indisponible.' }),
};
