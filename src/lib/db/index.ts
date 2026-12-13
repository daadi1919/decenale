import 'server-only';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

function createClient() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error('DATABASE_URL manquant : voir .env.example');
  return postgres(url, {
    // Compatible avec les poolers (PgBouncer, Neon, Supabase) en mode transaction.
    prepare: false,
    max: process.env.NODE_ENV === 'production' ? 5 : 10,
    idle_timeout: 20,
  });
}

// Réutilise la connexion entre rechargements à chaud en développement.
const globalForDb = globalThis as unknown as { __pg?: ReturnType<typeof postgres> };
const client = globalForDb.__pg ?? createClient();
if (process.env.NODE_ENV !== 'production') globalForDb.__pg = client;

export const db = drizzle(client, { schema });
export { schema };
