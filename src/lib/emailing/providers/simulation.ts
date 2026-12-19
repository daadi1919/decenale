/**
 * Fournisseur de simulation : parcourt tout le circuit (file, quotas, statuts) sans qu'aucun
 * e-mail ne sorte. Il applique la même exigence de consentement que Resend pour que les règles
 * de blocage soient vérifiables avant la mise en service.
 */
import { randomUUID } from 'node:crypto';
import type { EmailProvider } from './types';

export const SIMULATION_INFO = { key: 'simulation', label: 'Simulation (aucun envoi réel)', requiresExplicitOptIn: true, quotaTimeZone: 'UTC', real: false, maxRequestsPerSecond: 50 } as const;

export function createSimulationProvider(): EmailProvider {
  return {
    ...SIMULATION_INFO,
    async send() {
      return { kind: 'accepted', providerMessageId: `sim_${randomUUID()}` };
    },
    async testConnection() {
      return { ok: true, message: 'Simulation : aucun e-mail n’est réellement envoyé.' };
    },
    verifyWebhook() {
      return false;
    },
    parseWebhook() {
      return null;
    },
  };
}
