/**
 * Initialisation idempotente : n'écrase jamais un contenu existant.
 * Peut être relancé sans risque (ex. à chaque déploiement Vercel).
 */
import { count, eq } from 'drizzle-orm';
import { connect } from './db';
import * as t from '../src/lib/db/schema';
import { hashPassword, PASSWORD_MIN_LENGTH } from '../src/lib/auth/password';
import {
  articlesSeed,
  faqSeed,
  formsSeed,
  menusSeed,
  pagesSeed,
  productsSeed,
  settingsSeed,
  tradeCategoriesSeed,
  tradesSeed,
} from './seed-data';

const { db, client } = connect();
const isEmpty = async (table: typeof t.faqItems | typeof t.articles | typeof t.users) =>
  (await db.select({ c: count() }).from(table))[0]!.c === 0;

for (const [key, value] of Object.entries(settingsSeed)) {
  await db.insert(t.settings).values({ key, value }).onConflictDoNothing();
}
for (const [key, items] of Object.entries(menusSeed)) {
  await db.insert(t.navMenus).values({ key, items }).onConflictDoNothing();
}
for (const f of formsSeed) {
  await db.insert(t.formDefinitions).values(f).onConflictDoNothing();
}
for (const p of pagesSeed) {
  await db.insert(t.pages).values({ ...p, status: 'published', system: p.system ?? false }).onConflictDoNothing();
}
for (const [i, p] of productsSeed.entries()) {
  await db.insert(t.products).values({ ...p, position: i, status: 'published' }).onConflictDoNothing();
}
for (const [i, c] of tradeCategoriesSeed.entries()) {
  await db.insert(t.tradeCategories).values({ ...c, position: i }).onConflictDoNothing();
}
const cats = await db.select().from(t.tradeCategories);
for (const tr of tradesSeed) {
  await db
    .insert(t.trades)
    .values({
      slug: tr.slug,
      name: tr.name,
      categoryId: cats.find((c) => c.slug === tr.category)?.id ?? null,
      nafCodes: tr.naf,
      shortDescription: tr.shortDescription,
      content: tr.content,
      position: tr.position,
      status: 'published',
    })
    .onConflictDoNothing();
}
if (await isEmpty(t.faqItems)) {
  await db.insert(t.faqItems).values(faqSeed.map((f, i) => ({ ...f, position: i })));
}
if (await isEmpty(t.articles)) {
  await db.insert(t.articles).values(
    articlesSeed.map((a) => ({ ...a, status: 'published' as const, publishedAt: new Date(), authorName: 'M. Décennale' })),
  );
}

if (await isEmpty(t.users)) {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (email && password && password.length >= PASSWORD_MIN_LENGTH) {
    await db.insert(t.users).values({
      email,
      name: process.env.ADMIN_NAME ?? 'Administrateur',
      passwordHash: await hashPassword(password),
      role: 'admin',
    });
    console.log(`✔ Administrateur ${email} créé`);
  } else {
    console.warn(`⚠ Aucun compte créé : définissez ADMIN_EMAIL et ADMIN_PASSWORD (${PASSWORD_MIN_LENGTH}+ caractères).`);
  }
}

const [{ c }] = await db.select({ c: count() }).from(t.pages).where(eq(t.pages.status, 'published'));
console.log(`✔ Données initiales en place (${c} pages publiées)`);
await client.end();
