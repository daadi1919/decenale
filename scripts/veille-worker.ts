/**
 * Worker externe de la veille (facultatif) : exécute la même file de tâches que le
 * déclencheur Vercel, sans limite de durée de fonction, depuis n'importe quel serveur
 * Node.js disposant d'un accès à la base PostgreSQL.
 *
 *   DATABASE_URL=… AUTH_SECRET=… npm run veille:worker            # en continu
 *   DATABASE_URL=… AUTH_SECRET=… npm run veille:worker -- --once  # une seule tranche
 *
 * AUTH_SECRET doit être identique à celui de l'application (déchiffrement des identifiants
 * d'API). Les verrous de la file empêchent toute double exécution avec le déclencheur Vercel.
 */
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/lib/db/schema';
import { createCtx } from '../src/lib/veille/engine/context';
import { heartbeatWorker } from '../src/lib/veille/engine/jobs';
import { runTick } from '../src/lib/veille/engine/tick';
import { parseVeilleSettings, VEILLE_SETTINGS_KEY } from '../src/lib/veille/settings';

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL est requis.');
  process.exit(1);
}
const once = process.argv.includes('--once');
const idleMs = Number(process.env.VEILLE_WORKER_IDLE_SECONDS || 60) * 1000;
const client = postgres(url, { max: 3, prepare: false });
const db = drizzle(client, { schema });
const workerId = `externe:${hostname()}:${randomUUID().slice(0, 6)}`;
let stopping = false;
process.on('SIGINT', () => (stopping = true));
process.on('SIGTERM', () => (stopping = true));

async function loadSettings() {
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, VEILLE_SETTINGS_KEY));
  return parseVeilleSettings(row?.value);
}

async function main() {
  console.log(`[veille] worker ${workerId} démarré${once ? ' (une tranche)' : ''}.`);
  await heartbeatWorker(db, workerId, 'externe', { hostname: hostname(), version: process.version });
  do {
    const settings = await loadSettings();
    const ctx = createCtx({ db, settings, workerId, budgetMs: settings.technical.sliceSeconds * 1000 });
    try {
      const report = await runTick(ctx);
      await heartbeatWorker(db, workerId, 'externe', { processed: report.processed.length, error: null });
      if (report.processed.length || report.scheduled) console.log(`[veille] ${report.scheduled} tâche(s) planifiée(s), ${report.processed.length} traitée(s).`);
      if (!report.processed.length && !once) await new Promise((r) => setTimeout(r, idleMs));
    } catch (err) {
      console.error('[veille] erreur', err);
      await heartbeatWorker(db, workerId, 'externe', { error: (err as Error).message }).catch(() => {});
      if (!once) await new Promise((r) => setTimeout(r, idleMs));
    }
  } while (!once && !stopping);
  await client.end();
  console.log('[veille] worker arrêté.');
}

main().catch(async (err) => {
  console.error(err);
  await client.end();
  process.exit(1);
});
