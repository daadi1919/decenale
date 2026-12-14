import 'server-only';
import { unstable_cache } from 'next/cache';
import { and, asc, desc, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  articles,
  faqItems,
  formDefinitions,
  navMenus,
  pages,
  products,
  redirects,
  settings,
  testimonials,
  tradeCategories,
  trades,
} from '@/lib/db/schema';
import { SETTINGS_KEYS, parseSettings, type Settings } from '@/lib/settings/definitions';
import type { PublicFormDefinition } from '@/lib/forms/types';
import { CONTENT_TAG } from '@/lib/cache';

const cached = <A extends unknown[], R>(fn: (...args: A) => Promise<R>, key: string) =>
  unstable_cache(fn, [key], { tags: [CONTENT_TAG], revalidate: 3600 });

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

export const getSettings = cached(async (): Promise<Settings> => {
  const rows = await db.select().from(settings);
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return Object.fromEntries(SETTINGS_KEYS.map((k) => [k, parseSettings(k, map.get(k))])) as Settings;
}, 'settings');

export const getMenu = cached(async (key: string) => {
  const [row] = await db.select().from(navMenus).where(eq(navMenus.key, key));
  return row?.items ?? [];
}, 'menu');

export const getPage = cached(async (slug: string) => {
  const [row] = await db
    .select()
    .from(pages)
    .where(and(eq(pages.slug, slug), eq(pages.status, 'published')));
  return row ? { ...row, createdAt: iso(row.createdAt)!, updatedAt: iso(row.updatedAt)! } : null;
}, 'page');

export const getProducts = cached(async () => {
  return db
    .select({ slug: products.slug, name: products.name, shortDescription: products.shortDescription, image: products.image })
    .from(products)
    .where(eq(products.status, 'published'))
    .orderBy(asc(products.position), asc(products.name));
}, 'products');

export const getProduct = cached(async (slug: string) => {
  const [row] = await db
    .select()
    .from(products)
    .where(and(eq(products.slug, slug), eq(products.status, 'published')));
  return row ? { ...row, createdAt: iso(row.createdAt)!, updatedAt: iso(row.updatedAt)! } : null;
}, 'product');

export const getTradeCatalog = cached(async () => {
  const [cats, rows] = await Promise.all([
    db.select().from(tradeCategories).orderBy(asc(tradeCategories.position), asc(tradeCategories.name)),
    db
      .select({
        id: trades.id,
        slug: trades.slug,
        name: trades.name,
        categoryId: trades.categoryId,
        shortDescription: trades.shortDescription,
        nafCodes: trades.nafCodes,
        showOnHome: trades.showOnHome,
        image: trades.image,
      })
      .from(trades)
      .where(eq(trades.status, 'published'))
      .orderBy(asc(trades.position), asc(trades.name)),
  ]);
  return {
    categories: cats.map((c) => ({ id: c.id, slug: c.slug, name: c.name, description: c.description })),
    trades: rows,
  };
}, 'trade-catalog');

export const getTrade = cached(async (slug: string) => {
  const [row] = await db
    .select()
    .from(trades)
    .where(and(eq(trades.slug, slug), eq(trades.status, 'published')));
  return row ? { ...row, createdAt: iso(row.createdAt)!, updatedAt: iso(row.updatedAt)! } : null;
}, 'trade');

export const getArticles = cached(async (limit: number = 50) => {
  const rows = await db
    .select({
      slug: articles.slug,
      title: articles.title,
      excerpt: articles.excerpt,
      coverImage: articles.coverImage,
      publishedAt: articles.publishedAt,
      updatedAt: articles.updatedAt,
    })
    .from(articles)
    .where(and(eq(articles.status, 'published'), isNotNull(articles.publishedAt), sql`${articles.publishedAt} <= now()`))
    .orderBy(desc(articles.publishedAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, publishedAt: iso(r.publishedAt)!, updatedAt: iso(r.updatedAt)! }));
}, 'articles');

export const getArticle = cached(async (slug: string) => {
  const [row] = await db
    .select()
    .from(articles)
    .where(and(eq(articles.slug, slug), eq(articles.status, 'published'), sql`${articles.publishedAt} <= now()`));
  return row
    ? { ...row, publishedAt: iso(row.publishedAt)!, createdAt: iso(row.createdAt)!, updatedAt: iso(row.updatedAt)! }
    : null;
}, 'article');

export const getFaq = cached(async (group?: string) => {
  const rows = await db
    .select({ id: faqItems.id, question: faqItems.question, answer: faqItems.answer, groups: faqItems.groups })
    .from(faqItems)
    .where(eq(faqItems.published, true))
    .orderBy(asc(faqItems.position), asc(faqItems.createdAt));
  return group ? rows.filter((r) => r.groups.includes(group)) : rows;
}, 'faq');

export const getTestimonials = cached(async () => {
  return db
    .select({
      id: testimonials.id,
      authorName: testimonials.authorName,
      company: testimonials.company,
      trade: testimonials.trade,
      text: testimonials.text,
    })
    .from(testimonials)
    .where(
      and(eq(testimonials.published, true), eq(testimonials.consentToPublish, true), isNotNull(testimonials.verifiedAt)),
    )
    .orderBy(asc(testimonials.position));
}, 'testimonials');

export const getPublicForm = cached(async (key: string): Promise<PublicFormDefinition | null> => {
  const [row] = await db
    .select()
    .from(formDefinitions)
    .where(and(eq(formDefinitions.key, key), eq(formDefinitions.active, true)));
  // « prospect » est réservé aux prospects sortants de la veille : jamais un formulaire public.
  if (!row || row.type === 'prospect') return null;
  return {
    key: row.key,
    type: row.type,
    steps: row.steps,
    submitLabel: row.submitLabel,
    successTitle: row.successTitle,
    successMessage: row.successMessage,
    consentText: row.consentText,
  };
}, 'form');

export const getRedirect = cached(async (path: string) => {
  const [row] = await db
    .select({ destination: redirects.destination, permanent: redirects.permanent })
    .from(redirects)
    .where(eq(redirects.source, path));
  return row ?? null;
}, 'redirect');

export const getSitemapEntries = cached(async () => {
  const [p, pr, t, a] = await Promise.all([
    db.select({ slug: pages.slug, updatedAt: pages.updatedAt, noindex: pages.noindex }).from(pages).where(eq(pages.status, 'published')),
    db.select({ slug: products.slug, updatedAt: products.updatedAt, noindex: products.noindex }).from(products).where(eq(products.status, 'published')),
    db.select({ slug: trades.slug, updatedAt: trades.updatedAt, noindex: trades.noindex }).from(trades).where(eq(trades.status, 'published')),
    db
      .select({ slug: articles.slug, updatedAt: articles.updatedAt, noindex: articles.noindex })
      .from(articles)
      .where(and(eq(articles.status, 'published'), sql`${articles.publishedAt} <= now()`)),
  ]);
  const map = (rows: { slug: string; updatedAt: Date; noindex: boolean }[], prefix: string) =>
    rows.filter((r) => !r.noindex).map((r) => ({ path: prefix + r.slug, updatedAt: iso(r.updatedAt)! }));
  return [...map(p, '/'), ...map(pr, '/assurance/'), ...map(t, '/metiers/'), ...map(a, '/guides/')];
}, 'sitemap');
