/** Lecture des sources configurées (identifiants déchiffrés côté serveur uniquement). */
import { eq } from 'drizzle-orm';
import { veilleSources } from '@/lib/db/schema';
import { decryptJson } from '../secrets';
import { connectorFor } from '../connectors/registry';
import type { Connector, SourceRow } from '../connectors/types';
import type { Ctx } from './context';

export interface LoadedSource extends SourceRow {
  enabled: boolean;
  connector: Connector;
}

export async function loadSource(ctx: Ctx, key: string): Promise<LoadedSource | null> {
  const [row] = await ctx.db.select().from(veilleSources).where(eq(veilleSources.key, key));
  const connector = connectorFor(row?.connector ?? key);
  if (!row || !connector) return null;
  return { key: row.key, enabled: row.enabled, config: row.config, credentials: decryptJson(row.credentials), connector };
}

export async function markSource(ctx: Ctx, key: string, ok: boolean, error?: string) {
  const now = ctx.now();
  await ctx.db
    .update(veilleSources)
    .set(ok ? { lastSyncAt: now, lastSuccessAt: now } : { lastSyncAt: now, lastError: error?.slice(0, 1000) ?? null, lastErrorAt: now })
    .where(eq(veilleSources.key, key));
}
