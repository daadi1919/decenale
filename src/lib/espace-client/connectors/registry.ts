/**
 * Registre des connecteurs partenaires. Un partenaire choisit son connecteur dans le
 * back-office ; plusieurs partenaires fonctionnent simultanément, chacun avec sa configuration.
 */
import type { Partner } from '@/lib/db/schema';
import { decryptJson, encryptJson } from '@/lib/veille/secrets';
import { genericHttpConnector } from './generic-http';
import { kobaltConnector } from './kobalt';
import { envConfigSchema, integrationSchema, syncSchema, webhookSchema, type PartnerConnector, type PartnerRuntime } from './types';

/** Sans API : toutes les opérations sont traitées par le cabinet. */
export const manualConnector: PartnerConnector = {
  key: 'manual',
  label: 'Sans API (traitement par le cabinet)',
  description: 'Les déclarations et documents sont conservés dans l’application et traités manuellement par le cabinet, selon le canal disponible chez le partenaire.',
  configurable: false,
  supports: () => false,
  execute: async () => ({ ok: false, kind: 'unsupported', error: 'Partenaire sans API : traitement par le cabinet.' }),
};

export const CONNECTORS: PartnerConnector[] = [manualConnector, genericHttpConnector, kobaltConnector];

export function getConnector(key: string): PartnerConnector {
  return CONNECTORS.find((c) => c.key === key) ?? manualConnector;
}

/** Identifiants chiffrés : { sandbox: {...}, production: {...}, webhook: { secret } }. */
export type StoredCredentials = Partial<Record<'sandbox' | 'production' | 'webhook', Record<string, string>>>;

export function readCredentials(payload: string | null | undefined): StoredCredentials {
  const flat = decryptJson(payload);
  const out: StoredCredentials = {};
  for (const [k, v] of Object.entries(flat)) {
    const [scope, field] = k.split('.');
    if ((scope === 'sandbox' || scope === 'production' || scope === 'webhook') && field) (out[scope] ??= {})[field] = v;
  }
  return out;
}

export function writeCredentials(creds: StoredCredentials): string | null {
  const flat: Record<string, string> = {};
  for (const scope of ['sandbox', 'production', 'webhook'] as const) for (const [f, v] of Object.entries(creds[scope] ?? {})) if (v) flat[`${scope}.${f}`] = v;
  return Object.keys(flat).length ? encryptJson(flat) : null;
}

export function partnerRuntime(p: Partner): PartnerRuntime {
  const environment = p.environment === 'production' ? 'production' : 'sandbox';
  const creds = readCredentials(p.credentials);
  return {
    id: p.id,
    name: p.name,
    connector: p.connector,
    environment,
    env: envConfigSchema.parse(environment === 'production' ? p.productionConfig : p.sandboxConfig),
    operations: integrationSchema.parse(p.integration ?? {}).operations,
    credentials: creds[environment] ?? {},
  };
}

export const parseWebhook = (p: Partner) => webhookSchema.parse(p.webhook ?? {});
export const parseSync = (p: Partner) => syncSchema.parse(p.sync ?? {});
