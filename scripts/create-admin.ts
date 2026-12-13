/**
 * Crée ou réinitialise un compte administrateur.
 * Usage : npm run admin:create -- email@exemple.fr "Nom" (le mot de passe est demandé via ADMIN_PASSWORD)
 */
import { eq } from 'drizzle-orm';
import { connect } from './db';
import { users } from '../src/lib/db/schema';
import { hashPassword, PASSWORD_MIN_LENGTH } from '../src/lib/auth/password';

const [email = process.env.ADMIN_EMAIL, name = process.env.ADMIN_NAME ?? 'Administrateur'] = process.argv.slice(2);
const password = process.env.ADMIN_PASSWORD;
if (!email || !password) throw new Error('Indiquez un e-mail et définissez ADMIN_PASSWORD.');
if (password.length < PASSWORD_MIN_LENGTH) throw new Error(`Mot de passe : ${PASSWORD_MIN_LENGTH} caractères minimum.`);

const { db, client } = connect();
const passwordHash = await hashPassword(password);
const normalized = email.trim().toLowerCase();
const [existing] = await db.select().from(users).where(eq(users.email, normalized));
if (existing) {
  await db.update(users).set({ passwordHash, role: 'admin', active: true }).where(eq(users.id, existing.id));
  console.log(`✔ Compte ${normalized} réinitialisé (administrateur).`);
} else {
  await db.insert(users).values({ email: normalized, name, passwordHash, role: 'admin' });
  console.log(`✔ Compte administrateur ${normalized} créé.`);
}
await client.end();
