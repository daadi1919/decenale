/** Fournisseurs disponibles (informations publiques, sans secret). */
import { RESEND_INFO } from './resend';
import { SIMULATION_INFO } from './simulation';
import type { ProviderInfo } from './types';

export const PROVIDERS: ProviderInfo[] = [RESEND_INFO, SIMULATION_INFO];
export const providerInfo = (key: string): ProviderInfo | undefined => PROVIDERS.find((p) => p.key === key);
export const PROVIDER_KEYS = PROVIDERS.map((p) => p.key);
