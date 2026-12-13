import 'dotenv/config';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/lib/db/schema';

export function connect() {
  // Migrations et seed : connexion directe (non poolée) quand elle existe, comme fournie par Neon.
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) {
    throw new Error(
      'DATABASE_URL manquant. En local : voir .env.example. Sur Vercel : connectez une base Postgres (Neon) au projet pour cet environnement.',
    );
  }
  const client = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
  return { db: drizzle(client, { schema }), client };
}
