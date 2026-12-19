/**
 * Quotas : réservation atomique avant chaque envoi. Toutes les réservations passent par un même
 * verrou transactionnel PostgreSQL (pg_advisory_xact_lock) : même avec plusieurs exécutions
 * simultanées du moteur, le total réservé ne peut pas dépasser les plafonds.
 * Compteurs : jour métier (fuseau de la configuration), jour et mois du fournisseur (son fuseau),
 * jour de la campagne. La consommation constatée chez le fournisseur (envois hors module compris)
 * est prise en compte quand elle est plus élevée que nos propres compteurs.
 */
import { inArray, sql } from 'drizzle-orm';
import { mailQuotaCounters } from '@/lib/db/schema';
import type { Exec, Tx } from './db';

export const QUOTA_LOCK = 0x6d61696c; // « mail »

export interface QuotaKeys {
  business: string;
  providerDay: string;
  providerMonth: string;
  campaign?: string;
}

export interface QuotaLimits {
  /** Plafond quotidien global du module (0 : aucun envoi). */
  businessDaily: number;
  /** Plafond mensuel du module (0 : pas de plafond propre). */
  monthly: number;
  /** Plafonds du forfait fournisseur (0 : aucun). */
  providerDailyCap: number;
  providerMonthlyCap: number;
  /** Envois quotidiens réservés aux autres usages du compte fournisseur. */
  reservedOther: number;
  campaignDaily?: number | null;
}

export type QuotaScope = 'business_daily' | 'provider_daily' | 'monthly' | 'campaign_daily';
export type QuotaDecision = { ok: true } | { ok: false; scope: QuotaScope };

interface Row {
  key: string;
  count: number;
  observed: number | null;
  exhausted: boolean;
}

/** Décision pure à partir des compteurs (utilisée sous verrou et pour l'affichage). */
export function evaluateQuota(rows: Row[], keys: QuotaKeys, limits: QuotaLimits, n = 1): QuotaDecision {
  const get = (k?: string) => rows.find((r) => r.key === k) ?? { key: k ?? '', count: 0, observed: null, exhausted: false };
  const biz = get(keys.business);
  if (biz.count + n > limits.businessDaily) return { ok: false, scope: 'business_daily' };
  const day = get(keys.providerDay);
  if (day.exhausted) return { ok: false, scope: 'provider_daily' };
  if (limits.providerDailyCap > 0 && Math.max(day.count + limits.reservedOther, day.observed ?? 0) + n > limits.providerDailyCap) return { ok: false, scope: 'provider_daily' };
  const month = get(keys.providerMonth);
  if (month.exhausted) return { ok: false, scope: 'monthly' };
  const monthCap = [limits.monthly, limits.providerMonthlyCap].filter((x) => x > 0);
  if (monthCap.length && Math.max(month.count, month.observed ?? 0) + n > Math.min(...monthCap)) return { ok: false, scope: 'monthly' };
  if (keys.campaign && limits.campaignDaily && limits.campaignDaily > 0 && get(keys.campaign).count + n > limits.campaignDaily) return { ok: false, scope: 'campaign_daily' };
  return { ok: true };
}

const keyList = (k: QuotaKeys) => [k.business, k.providerDay, k.providerMonth, ...(k.campaign ? [k.campaign] : [])];
export const serializeKeys = (k: QuotaKeys) => keyList(k).join('|');

export async function readCounters(db: Exec, keys: string[]): Promise<Row[]> {
  if (!keys.length) return [];
  return db.select({ key: mailQuotaCounters.key, count: mailQuotaCounters.count, observed: mailQuotaCounters.observed, exhausted: mailQuotaCounters.exhausted }).from(mailQuotaCounters).where(inArray(mailQuotaCounters.key, keys));
}

/** À appeler dans une transaction : verrouille, vérifie et incrémente tous les compteurs. */
export async function reserveQuota(tx: Tx, keys: QuotaKeys, limits: QuotaLimits): Promise<QuotaDecision> {
  await tx.execute(sql`select pg_advisory_xact_lock(${QUOTA_LOCK})`);
  const rows = await readCounters(tx, keyList(keys));
  const decision = evaluateQuota(rows, keys, limits);
  if (!decision.ok) return decision;
  for (const key of keyList(keys)) {
    await tx
      .insert(mailQuotaCounters)
      .values({ key, count: 1 })
      .onConflictDoUpdate({ target: mailQuotaCounters.key, set: { count: sql`${mailQuotaCounters.count} + 1`, updatedAt: new Date() } });
  }
  return decision;
}

/** Libère une réservation (envoi non effectué). Les clés sont celles enregistrées sur le message. */
export async function releaseQuota(db: Exec, serialized: string | null | undefined): Promise<void> {
  const keys = (serialized ?? '').split('|').filter(Boolean);
  if (!keys.length) return;
  await db
    .update(mailQuotaCounters)
    .set({ count: sql`greatest(${mailQuotaCounters.count} - 1, 0)`, updatedAt: new Date() })
    .where(inArray(mailQuotaCounters.key, keys));
}

/** Le fournisseur a signalé un quota atteint : plus aucune réservation sur cette période. */
export async function markExhausted(db: Exec, key: string): Promise<void> {
  await db
    .insert(mailQuotaCounters)
    .values({ key, count: 0, exhausted: true })
    .onConflictDoUpdate({ target: mailQuotaCounters.key, set: { exhausted: true, updatedAt: new Date() } });
}

/** Consommation constatée chez le fournisseur (en-têtes de réponse). */
export async function recordObserved(db: Exec, key: string, value: number): Promise<void> {
  await db
    .insert(mailQuotaCounters)
    .values({ key, count: 0, observed: value })
    .onConflictDoUpdate({ target: mailQuotaCounters.key, set: { observed: sql`greatest(coalesce(${mailQuotaCounters.observed}, 0), ${value})`, updatedAt: new Date() } });
}

/** Réservation hors campagne (e-mail de test) dans sa propre transaction. */
export async function reserveStandalone(db: { transaction: <T>(fn: (tx: Tx) => Promise<T>) => Promise<T> }, keys: QuotaKeys, limits: QuotaLimits): Promise<QuotaDecision> {
  return db.transaction((tx) => reserveQuota(tx, keys, limits));
}

export const QUOTA_SCOPE_LABELS: Record<QuotaScope, string> = {
  business_daily: 'Quota quotidien global atteint',
  provider_daily: 'Quota quotidien du fournisseur atteint',
  monthly: 'Quota mensuel atteint',
  campaign_daily: 'Limite quotidienne de la campagne atteinte',
};
