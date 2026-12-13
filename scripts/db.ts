import 'dotenv/config';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/lib/db/schema';

export function connect() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL manquant (voir .env.example).');
  const client = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
  return { db: drizzle(client, { schema }), client };
}
