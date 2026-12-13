import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { connect } from './db';

const { db, client } = connect();
await migrate(db, { migrationsFolder: './drizzle' });
console.log('✔ Migrations appliquées');
await client.end();
