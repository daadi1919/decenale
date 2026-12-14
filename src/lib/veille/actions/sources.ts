'use server';

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { veilleSources } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { connectorFor } from '../connectors/registry';
import { decryptJson, encryptJson } from '../secrets';
import { webCtx } from '../server';
import { bool, guard, refresh, str } from './common';

/** Enregistre la configuration d'une source. Un secret laissé vide conserve la valeur enregistrée. */
export async function saveSourceAction(key: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('veille:sources');
  if ('error' in g) return g.error;
  const connector = connectorFor(key);
  if (!connector) return { ok: false, message: 'Source inconnue.' };
  const [existing] = await db.select().from(veilleSources).where(eq(veilleSources.key, key));
  const config: Record<string, string | number | boolean> = {};
  for (const f of connector.configFields) {
    const v = str(fd, `config_${f.key}`);
    if (!v) continue;
    if (f.type === 'url' && !/^https:\/\//.test(v)) return { ok: false, message: `${f.label} : URL https attendue.` };
    config[f.key] = f.type === 'number' ? Number(v) : v;
  }
  const creds = decryptJson(existing?.credentials);
  for (const f of connector.credentialFields) {
    const v = str(fd, `cred_${f.key}`);
    if (v) creds[f.key] = v;
    if (bool(fd, `clear_${f.key}`)) delete creds[f.key];
  }
  const enabled = bool(fd, 'enabled');
  const missing = connector.credentialFields.filter((f) => f.required && !creds[f.key]);
  if (enabled && missing.length) return { ok: false, message: `Activation impossible : ${missing.map((m) => m.label).join(', ')} manquant(s).` };
  let credentials: string | null;
  try {
    credentials = Object.keys(creds).length ? encryptJson(creds) : null;
  } catch (err) {
    return { ok: false, message: (err as Error).message };
  }
  await db
    .insert(veilleSources)
    .values({ key, connector: connector.key, name: connector.label, enabled, config, credentials })
    .onConflictDoUpdate({ target: veilleSources.key, set: { enabled, config, credentials, updatedAt: new Date() } });
  refresh('/admin/veille/sources');
  return { ok: true, message: enabled ? 'Source enregistrée et activée.' : 'Source enregistrée (désactivée).' };
}

export async function testSourceAction(key: string): Promise<ActionResult> {
  const g = await guard('veille:sources');
  if ('error' in g) return g.error;
  const connector = connectorFor(key);
  const [row] = await db.select().from(veilleSources).where(eq(veilleSources.key, key));
  if (!connector || !row) return { ok: false, message: 'Enregistrez la configuration avant de tester.' };
  const ctx = await webCtx(30_000, 'test');
  let ok = false;
  let message: string;
  try {
    const r = await connector.test(ctx, { key, config: row.config, credentials: decryptJson(row.credentials) });
    ok = r.ok;
    message = r.message;
  } catch (err) {
    message = `Échec : ${(err as Error).message}`;
  }
  await db.update(veilleSources).set({ lastTestAt: new Date(), lastTestOk: ok, lastTestMessage: message.slice(0, 1000) }).where(eq(veilleSources.key, key));
  refresh('/admin/veille/sources');
  return { ok, message };
}

export async function deleteSourceAction(key: string): Promise<ActionResult> {
  const g = await guard('veille:sources');
  if ('error' in g) return g.error;
  await db.delete(veilleSources).where(eq(veilleSources.key, key));
  refresh('/admin/veille/sources');
  return { ok: true, message: 'Configuration et identifiants supprimés.' };
}
