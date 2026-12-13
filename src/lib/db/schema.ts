import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type { FormStep } from '@/lib/forms/types';
import type { Section } from '@/lib/blocks/types';
import type { NavItem } from '@/lib/content/nav-types';

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

const seo = {
  seoTitle: text('seo_title'),
  seoDescription: text('seo_description'),
  ogImage: text('og_image'),
  noindex: boolean('noindex').notNull().default(false),
};

/* ───────────────────────── Comptes & sessions ───────────────────────── */

export const roleEnum = pgEnum('role', ['admin', 'editor', 'sales']);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: roleEnum('role').notNull().default('editor'),
  active: boolean('active').notNull().default(true),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  ...timestamps,
});

export const sessions = pgTable(
  'sessions',
  {
    /** SHA-256 du jeton stocké dans le cookie : le jeton brut n'est jamais en base. */
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    userAgent: text('user_agent'),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

/* ───────────────────────── Contenu ───────────────────────── */

/** Paramètres généraux : un enregistrement par groupe (site, contact, legal, seo…). */
export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const contentStatusEnum = pgEnum('content_status', ['draft', 'published']);

export const pages = pgTable('pages', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Chemin sans barre initiale. Chaîne vide = page d'accueil. */
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  sections: jsonb('sections').$type<Section[]>().notNull().default([]),
  status: contentStatusEnum('status').notNull().default('draft'),
  /** Pages système (accueil, devis, légales) : non supprimables, slug figé. */
  system: boolean('system').notNull().default(false),
  ...seo,
  ...timestamps,
});

export const navMenus = pgTable('nav_menus', {
  key: text('key').primaryKey(),
  items: jsonb('items').$type<NavItem[]>().notNull().default([]),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const products = pgTable('products', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  shortDescription: text('short_description').notNull().default(''),
  /** Markdown. */
  content: text('content').notNull().default(''),
  guarantees: jsonb('guarantees').$type<{ title: string; description: string }[]>().notNull().default([]),
  image: text('image'),
  sections: jsonb('sections').$type<Section[]>().notNull().default([]),
  position: integer('position').notNull().default(0),
  status: contentStatusEnum('status').notNull().default('draft'),
  ...seo,
  ...timestamps,
});

export const tradeCategories = pgTable('trade_categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  position: integer('position').notNull().default(0),
  ...timestamps,
});

export const trades = pgTable('trades', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  categoryId: uuid('category_id').references(() => tradeCategories.id, { onDelete: 'set null' }),
  /** Codes NAF/APE (ex. 43.99C) servant à présélectionner le métier après recherche SIREN. */
  nafCodes: text('naf_codes').array().notNull().default(sql`'{}'::text[]`),
  shortDescription: text('short_description').notNull().default(''),
  content: text('content').notNull().default(''),
  image: text('image'),
  sections: jsonb('sections').$type<Section[]>().notNull().default([]),
  showOnHome: boolean('show_on_home').notNull().default(true),
  position: integer('position').notNull().default(0),
  status: contentStatusEnum('status').notNull().default('draft'),
  ...seo,
  ...timestamps,
});

export const articles = pgTable('articles', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  excerpt: text('excerpt').notNull().default(''),
  content: text('content').notNull().default(''),
  coverImage: text('cover_image'),
  authorName: text('author_name'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  status: contentStatusEnum('status').notNull().default('draft'),
  ...seo,
  ...timestamps,
});

export const faqItems = pgTable('faq_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  /** Groupes d'affichage (ex. « accueil », « decennale », « rc-pro »). */
  groups: text('groups').array().notNull().default(sql`'{}'::text[]`),
  position: integer('position').notNull().default(0),
  published: boolean('published').notNull().default(true),
  ...timestamps,
});

/**
 * Témoignages : publication impossible sans preuve d'authenticité
 * (source + date de vérification), contrôlé côté serveur.
 */
export const testimonials = pgTable('testimonials', {
  id: uuid('id').primaryKey().defaultRandom(),
  authorName: text('author_name').notNull(),
  company: text('company'),
  trade: text('trade'),
  text: text('text').notNull(),
  sourceNote: text('source_note').notNull().default(''),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  consentToPublish: boolean('consent_to_publish').notNull().default(false),
  published: boolean('published').notNull().default(false),
  position: integer('position').notNull().default(0),
  ...timestamps,
});

export const media = pgTable('media', {
  id: uuid('id').primaryKey().defaultRandom(),
  url: text('url').notNull(),
  pathname: text('pathname').notNull(),
  alt: text('alt').notNull().default(''),
  contentType: text('content_type').notNull(),
  size: integer('size').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const redirects = pgTable('redirects', {
  id: uuid('id').primaryKey().defaultRandom(),
  source: text('source').notNull().unique(),
  destination: text('destination').notNull(),
  permanent: boolean('permanent').notNull().default(true),
  hits: integer('hits').notNull().default(0),
  ...timestamps,
});

/* ───────────────────────── Formulaires & prospects ───────────────────────── */

export const formTypeEnum = pgEnum('form_type', ['quote', 'callback', 'contact']);

export const formDefinitions = pgTable('form_definitions', {
  key: text('key').primaryKey(),
  name: text('name').notNull(),
  type: formTypeEnum('type').notNull(),
  steps: jsonb('steps').$type<FormStep[]>().notNull(),
  submitLabel: text('submit_label').notNull().default('Envoyer'),
  successTitle: text('success_title').notNull().default('Merci !'),
  successMessage: text('success_message').notNull().default(''),
  consentText: text('consent_text').notNull(),
  active: boolean('active').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const leadStatusEnum = pgEnum('lead_status', [
  'new',
  'contacted',
  'qualifying',
  'awaiting_documents',
  'submitted_to_partner',
  'proposal_sent',
  'won',
  'lost',
  'spam',
]);

export const leads = pgTable(
  'leads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Référence lisible communiquée au prospect, ex. MD-2026-0F3K9Q. */
    reference: text('reference').notNull().unique(),
    type: formTypeEnum('type').notNull(),
    formKey: text('form_key').notNull(),
    status: leadStatusEnum('status').notNull().default('new'),
    // Colonnes « cœur » extraites des réponses (recherche, tri, futur CRM).
    companyName: text('company_name'),
    siren: text('siren'),
    siret: text('siret'),
    firstName: text('first_name'),
    lastName: text('last_name'),
    email: text('email'),
    phone: text('phone'),
    postalCode: text('postal_code'),
    primaryTrade: text('primary_trade'),
    productInterest: text('product_interest'),
    /** Toutes les réponses validées, indexées par clé de champ. */
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    /** Définition du formulaire au moment de l'envoi (libellés), pour l'historique. */
    formSnapshot: jsonb('form_snapshot').$type<FormStep[]>(),
    consentText: text('consent_text').notNull(),
    consentAt: timestamp('consent_at', { withTimezone: true }).notNull(),
    source: jsonb('source').$type<Record<string, string>>().notNull().default({}),
    ipHash: text('ip_hash'),
    /** Jeton haché permettant au prospect de compléter sa demande (étapes facultatives). */
    complementTokenHash: text('complement_token_hash'),
    complementExpiresAt: timestamp('complement_expires_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    // Préparation des modules futurs (CRM, partenaires).
    assignedToId: uuid('assigned_to_id').references(() => users.id, { onDelete: 'set null' }),
    partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'set null' }),
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).notNull().defaultNow(),
    anonymizedAt: timestamp('anonymized_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('leads_status_idx').on(t.status),
    index('leads_created_idx').on(t.createdAt),
    index('leads_activity_idx').on(t.lastActivityAt),
  ],
);

export const leadEventTypeEnum = pgEnum('lead_event_type', [
  'created',
  'completed',
  'status_changed',
  'note',
  'assigned',
  'anonymized',
  'notification',
]);

export const leadEvents = pgTable(
  'lead_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    leadId: uuid('lead_id')
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    type: leadEventTypeEnum('type').notNull(),
    fromStatus: leadStatusEnum('from_status'),
    toStatus: leadStatusEnum('to_status'),
    note: text('note'),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('lead_events_lead_idx').on(t.leadId)],
);

/* ───────────────────────── Préparation courtage (modules futurs) ───────────────────────── */

/**
 * Partenaires / grossistes / compagnies. Table prête, sans interface :
 * aucun partenaire n'est inventé. Voir src/lib/brokerage/.
 */
export const partners = pgTable('partners', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  kind: text('kind').notNull().default('wholesaler'),
  active: boolean('active').notNull().default(false),
  /** Règles d'éligibilité déclaratives, saisies à partir des documents du partenaire. */
  eligibilityRules: jsonb('eligibility_rules').$type<unknown[]>().notNull().default([]),
  integration: jsonb('integration').$type<Record<string, unknown>>().notNull().default({}),
  notes: text('notes').notNull().default(''),
  ...timestamps,
});

export const leadDocuments = pgTable('lead_documents', {
  id: uuid('id').primaryKey().defaultRandom(),
  leadId: uuid('lead_id')
    .notNull()
    .references(() => leads.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  status: text('status').notNull().default('requested'),
  url: text('url'),
  ...timestamps,
});

/* ───────────────────────── Technique ───────────────────────── */

/** Limitation de débit en base : fonctionne sur plusieurs instances serverless. */
export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text('key').primaryKey(),
    count: integer('count').notNull().default(0),
    resetAt: timestamp('reset_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('rate_limits_reset_idx').on(t.resetAt)],
);

export type User = typeof users.$inferSelect;
export type Role = (typeof roleEnum.enumValues)[number];
export type Page = typeof pages.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Trade = typeof trades.$inferSelect;
export type TradeCategory = typeof tradeCategories.$inferSelect;
export type Article = typeof articles.$inferSelect;
export type FaqItem = typeof faqItems.$inferSelect;
export type Testimonial = typeof testimonials.$inferSelect;
export type Media = typeof media.$inferSelect;
export type FormDefinition = typeof formDefinitions.$inferSelect;
export type Lead = typeof leads.$inferSelect;
export type LeadEvent = typeof leadEvents.$inferSelect;
export type LeadStatus = (typeof leadStatusEnum.enumValues)[number];
export type FormType = (typeof formTypeEnum.enumValues)[number];

