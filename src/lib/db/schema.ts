import { sql } from 'drizzle-orm';
import {
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { FormStep } from '@/lib/forms/types';
import type { CampaignCriteria, EnrichmentPlan, RuleCondition, ScheduleConfig } from '@/lib/veille/types';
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

/**
 * Types de formulaire et de demande. « prospect » n'est utilisé que par les prospects
 * sortants issus de la veille : aucun formulaire public ne porte ce type.
 */
export const formTypeEnum = pgEnum('form_type', ['quote', 'callback', 'contact', 'prospect']);

/** Origine commerciale d'une demande : entrante (formulaires du site) ou sortante (veille). */
export const leadOriginEnum = pgEnum('lead_origin', ['inbound', 'outbound']);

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
    /** Origine : les demandes existantes et celles des formulaires restent « inbound ». */
    origin: leadOriginEnum('origin').notNull().default('inbound'),
    /** Clé du formulaire d'envoi. Vide pour un prospect sortant (aucun formulaire rempli). */
    formKey: text('form_key'),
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
    /** Mention affichée et date du consentement. Vides pour un prospect sortant : aucun consentement n'est inventé. */
    consentText: text('consent_text'),
    consentAt: timestamp('consent_at', { withTimezone: true }),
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
    /**
     * Conditions de finalisation attestées par le cabinet avant le passage à « Gagné »
     * (dossier complet, pièces reçues, signature, validation du partenaire) : date et auteur.
     */
    finalization: jsonb('finalization').$type<Record<string, { at: string; by: string | null }>>().notNull().default({}),
    ...timestamps,
  },
  (t) => [
    index('leads_status_idx').on(t.status),
    index('leads_created_idx').on(t.createdAt),
    index('leads_activity_idx').on(t.lastActivityAt),
    index('leads_origin_idx').on(t.origin),
    index('leads_siren_idx').on(t.siren),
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
  'veille_transfer',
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
  /* Espace client : connecteur API configurable (aucun fournisseur ni endpoint par défaut). */
  slug: text('slug').unique(),
  /** Adaptateur technique : « manual » (sans API), « generic-http » (configurable) ou adaptateur dédié. */
  connector: text('connector').notNull().default('manual'),
  /** Environnement utilisé : « sandbox » ou « production ». */
  environment: text('environment').notNull().default('sandbox'),
  sandboxConfig: jsonb('sandbox_config').$type<Record<string, unknown>>().notNull().default({}),
  productionConfig: jsonb('production_config').$type<Record<string, unknown>>().notNull().default({}),
  /** Identifiants chiffrés (AES-256-GCM) : { sandbox: {...}, production: {...}, webhook: {...} }. */
  credentials: text('credentials'),
  webhook: jsonb('webhook').$type<Record<string, unknown>>().notNull().default({}),
  /** Fréquences de synchronisation saisies par l'administrateur (aucune par défaut). */
  sync: jsonb('sync').$type<Record<string, unknown>>().notNull().default({}),
  lastTestAt: timestamp('last_test_at', { withTimezone: true }),
  lastTestResult: jsonb('last_test_result').$type<Record<string, unknown>>(),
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

/* ───────────────────────── Veille et prospection ─────────────────────────
 * Module de détection d'entreprises et d'événements. Aucune donnée métier n'est
 * créée par les migrations ni par le seed : codes NAF surveillés, groupes, campagnes,
 * critères de scoring, statuts et priorités sont saisis depuis le back-office.
 */

export const veilleCampaignStatusEnum = pgEnum('veille_campaign_status', ['draft', 'active', 'paused', 'disabled']);
export const veilleJobStatusEnum = pgEnum('veille_job_status', ['queued', 'running', 'paused', 'succeeded', 'failed', 'cancelled']);
export const veilleJobTypeEnum = pgEnum('veille_job_type', ['collect', 'sync', 'enrich', 'transfer']);

/** Versions de nomenclature importées (ex. NAF rév. 2, NAF 2025). Clé et libellé saisis à l'import. */
export const nafNomenclatures = pgTable('naf_nomenclatures', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: text('key').notNull().unique(),
  label: text('label').notNull(),
  sourceUrl: text('source_url'),
  notes: text('notes').notNull().default(''),
  importedAt: timestamp('imported_at', { withTimezone: true }),
  ...timestamps,
});

/** Catalogue de sélection : l'import ne déclenche aucune collecte. */
export const nafCodes = pgTable(
  'naf_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    nomenclatureId: uuid('nomenclature_id')
      .notNull()
      .references(() => nafNomenclatures.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    label: text('label').notNull(),
    level: text('level'),
    ...timestamps,
  },
  (t) => [uniqueIndex('naf_codes_nomenclature_code_uq').on(t.nomenclatureId, t.code), index('naf_codes_code_idx').on(t.code)],
);

export const nafCorrespondences = pgTable(
  'naf_correspondences',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    fromCodeId: uuid('from_code_id')
      .notNull()
      .references(() => nafCodes.id, { onDelete: 'cascade' }),
    toCodeId: uuid('to_code_id')
      .notNull()
      .references(() => nafCodes.id, { onDelete: 'cascade' }),
    /** Type de correspondance tel que publié (ex. « Unique », « Multiple »). */
    kind: text('kind'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('naf_corr_uq').on(t.fromCodeId, t.toCodeId), index('naf_corr_to_idx').on(t.toCodeId)],
);

/** Codes NAF surveillés : vide à la première utilisation. */
export const veilleWatchedNaf = pgTable('veille_watched_naf', {
  id: uuid('id').primaryKey().defaultRandom(),
  nafCodeId: uuid('naf_code_id')
    .notNull()
    .unique()
    .references(() => nafCodes.id, { onDelete: 'cascade' }),
  active: boolean('active').notNull().default(true),
  note: text('note').notNull().default(''),
  ...timestamps,
});

export const veilleGroups = pgTable('veille_groups', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  description: text('description').notNull().default(''),
  active: boolean('active').notNull().default(true),
  ...timestamps,
});

export const veilleGroupNaf = pgTable(
  'veille_group_naf',
  {
    groupId: uuid('group_id')
      .notNull()
      .references(() => veilleGroups.id, { onDelete: 'cascade' }),
    nafCodeId: uuid('naf_code_id')
      .notNull()
      .references(() => nafCodes.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.nafCodeId] })],
);

/** Niveaux de priorité configurables (aucun par défaut). */
export const veillePriorities = pgTable('veille_priorities', {
  id: uuid('id').primaryKey().defaultRandom(),
  label: text('label').notNull().unique(),
  /** Rang d'affichage et de tri : 1 = le plus prioritaire. */
  rank: integer('rank').notNull().default(0),
  color: text('color'),
  ...timestamps,
});

/** Statuts d'opportunité configurables (aucun par défaut). */
export const veilleOpportunityStatuses = pgTable('veille_opportunity_statuses', {
  id: uuid('id').primaryKey().defaultRandom(),
  label: text('label').notNull().unique(),
  position: integer('position').notNull().default(0),
  closed: boolean('closed').notNull().default(false),
  color: text('color'),
  ...timestamps,
});

export const veilleCampaigns = pgTable('veille_campaigns', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  description: text('description').notNull().default(''),
  status: veilleCampaignStatusEnum('status').notNull().default('draft'),
  priorityId: uuid('priority_id').references(() => veillePriorities.id, { onDelete: 'set null' }),
  criteria: jsonb('criteria').$type<CampaignCriteria>().notNull().default({}),
  /** Clés des connecteurs utilisés. */
  sources: text('sources').array().notNull().default(sql`'{}'::text[]`),
  /** Types d'événements surveillés (aucun présélectionné). */
  eventTypes: text('event_types').array().notNull().default(sql`'{}'::text[]`),
  /** Planification ; vide = exécution manuelle uniquement. */
  schedule: jsonb('schedule').$type<ScheduleConfig>(),
  enrichment: jsonb('enrichment').$type<EnrichmentPlan>(),
  lastRunAt: timestamp('last_run_at', { withTimezone: true }),
  lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
  nextRunAt: timestamp('next_run_at', { withTimezone: true }),
  createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  ...timestamps,
});

export const veilleCampaignNaf = pgTable(
  'veille_campaign_naf',
  {
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => veilleCampaigns.id, { onDelete: 'cascade' }),
    nafCodeId: uuid('naf_code_id')
      .notNull()
      .references(() => nafCodes.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.nafCodeId] })],
);

export const veilleCampaignGroups = pgTable(
  'veille_campaign_groups',
  {
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => veilleCampaigns.id, { onDelete: 'cascade' }),
    groupId: uuid('group_id')
      .notNull()
      .references(() => veilleGroups.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.groupId] })],
);

/** Point de synchronisation par campagne et par source (reprise et collecte incrémentale). */
export const veilleSyncStates = pgTable(
  'veille_sync_states',
  {
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => veilleCampaigns.id, { onDelete: 'cascade' }),
    sourceKey: text('source_key').notNull(),
    initialDone: boolean('initial_done').notNull().default(false),
    /** Borne de la dernière synchronisation réussie (format propre à la source). */
    watermark: text('watermark'),
    lastRunAt: timestamp('last_run_at', { withTimezone: true }),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    lastError: text('last_error'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.sourceKey] })],
);

export const veilleCompanies = pgTable(
  'veille_companies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Identifiant métier principal. */
    siren: text('siren').notNull().unique(),
    name: text('name'),
    commercialName: text('commercial_name'),
    enseigne: text('enseigne'),
    sigle: text('sigle'),
    legalFormCode: text('legal_form_code'),
    legalFormLabel: text('legal_form_label'),
    capitalAmount: numeric('capital_amount', { precision: 18, scale: 2 }),
    capitalCurrency: text('capital_currency'),
    nafCode: text('naf_code'),
    nafLabel: text('naf_label'),
    nafNomenclature: text('naf_nomenclature'),
    mainActivity: text('main_activity'),
    declaredActivities: jsonb('declared_activities').$type<DeclaredActivity[]>().notNull().default([]),
    creationDate: date('creation_date'),
    registrationDate: date('registration_date'),
    activityStartDate: date('activity_start_date'),
    /** A = active, C = cessée (Sirene). */
    adminStatus: text('admin_status'),
    headSiret: text('head_siret'),
    address: text('address'),
    postalCode: text('postal_code'),
    city: text('city'),
    cityCode: text('city_code'),
    department: text('department'),
    region: text('region'),
    workforceRange: text('workforce_range'),
    isSoleProprietor: boolean('is_sole_proprietor'),
    /** Statut de diffusion Sirene (O / P). */
    diffusionStatus: text('diffusion_status'),
    /**
     * Opposition à la prospection : diffusion partielle Sirene, opposition RNE
     * (diffusionCommerciale = false) ou opposition signalée par l'annuaire.
     * Une entreprise opposée ne génère ni opportunité ni prospect.
     */
    prospectingOptOut: boolean('prospecting_opt_out').notNull().default(false),
    optOutReason: text('opt_out_reason'),
    sources: text('sources').array().notNull().default(sql`'{}'::text[]`),
    /** Source ayant fourni la valeur actuelle de chaque champ (évite les faux changements entre sources). */
    fieldSources: jsonb('field_sources').$type<Record<string, string>>().notNull().default({}),
    /** Dernière interrogation réussie de chaque source pour cette entreprise. */
    sourceSyncedAt: jsonb('source_synced_at').$type<Record<string, string>>().notNull().default({}),
    firstDetectedAt: timestamp('first_detected_at', { withTimezone: true }).notNull().defaultNow(),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    enrichmentStatus: text('enrichment_status').notNull().default('none'),
    qualificationStatus: text('qualification_status').notNull().default('unqualified'),
    score: integer('score'),
    scoreManual: boolean('score_manual').notNull().default(false),
    priorityId: uuid('priority_id').references(() => veillePriorities.id, { onDelete: 'set null' }),
    notes: text('notes').notNull().default(''),
    ...timestamps,
  },
  (t) => [
    index('veille_companies_naf_idx').on(t.nafCode),
    index('veille_companies_postal_idx').on(t.postalCode),
    index('veille_companies_dept_idx').on(t.department),
    index('veille_companies_creation_idx').on(t.creationDate),
    index('veille_companies_detected_idx').on(t.firstDetectedAt),
  ],
);

export const veilleEstablishments = pgTable(
  'veille_establishments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    siret: text('siret').notNull().unique(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => veilleCompanies.id, { onDelete: 'cascade' }),
    siren: text('siren').notNull(),
    isHead: boolean('is_head').notNull().default(false),
    kind: text('kind'),
    name: text('name'),
    enseigne: text('enseigne'),
    address: text('address'),
    postalCode: text('postal_code'),
    city: text('city'),
    cityCode: text('city_code'),
    department: text('department'),
    nafCode: text('naf_code'),
    creationDate: date('creation_date'),
    adminStatus: text('admin_status'),
    diffusionStatus: text('diffusion_status'),
    ...timestamps,
  },
  (t) => [index('veille_establishments_company_idx').on(t.companyId)],
);

/** Dirigeants déclarés (personnes physiques ou morales). */
export const veillePeople = pgTable(
  'veille_people',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => veilleCompanies.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    lastName: text('last_name'),
    firstNames: text('first_names'),
    denomination: text('denomination'),
    legalSiren: text('legal_siren'),
    /** Clé de dédoublonnage normalisée (nom + prénoms, ou SIREN de la personne morale). */
    dedupKey: text('dedup_key').notNull(),
    sources: text('sources').array().notNull().default(sql`'{}'::text[]`),
    /** Opposition du déclarant à l'usage commercial de ses données (RNE). */
    prospectingOptOut: boolean('prospecting_opt_out').notNull().default(false),
    ...timestamps,
  },
  (t) => [uniqueIndex('veille_people_uq').on(t.companyId, t.dedupKey)],
);

export const veilleMandates = pgTable(
  'veille_mandates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    personId: uuid('person_id')
      .notNull()
      .references(() => veillePeople.id, { onDelete: 'cascade' }),
    companyId: uuid('company_id')
      .notNull()
      .references(() => veilleCompanies.id, { onDelete: 'cascade' }),
    role: text('role'),
    roleCode: text('role_code'),
    roleKey: text('role_key').notNull(),
    startDate: date('start_date'),
    endDate: date('end_date'),
    /** current, former ou unknown selon les données disponibles. */
    status: text('status').notNull().default('unknown'),
    sourceKey: text('source_key').notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [uniqueIndex('veille_mandates_uq').on(t.personId, t.roleKey), index('veille_mandates_company_idx').on(t.companyId)],
);

/** Coordonnées professionnelles publiées. Jamais inventées : chaque ligne cite sa source. */
export const veilleContacts = pgTable(
  'veille_contacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => veilleCompanies.id, { onDelete: 'cascade' }),
    establishmentId: uuid('establishment_id').references(() => veilleEstablishments.id, { onDelete: 'set null' }),
    kind: text('kind').notNull(),
    value: text('value').notNull(),
    normalizedValue: text('normalized_value').notNull(),
    scope: text('scope').notNull().default('company'),
    contactLabel: text('contact_label'),
    sourceKey: text('source_key').notNull(),
    sourceUrl: text('source_url'),
    discoveredAt: timestamp('discovered_at', { withTimezone: true }).notNull().defaultNow(),
    lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }),
    /** Confiance dans la correspondance avec l'entreprise (0 à 100). */
    confidence: integer('confidence'),
    verificationStatus: text('verification_status').notNull().default('unverified'),
    manual: boolean('manual').notNull().default(false),
    ...timestamps,
  },
  (t) => [uniqueIndex('veille_contacts_uq').on(t.companyId, t.kind, t.normalizedValue), index('veille_contacts_kind_idx').on(t.kind)],
);

export const veilleEvents = pgTable(
  'veille_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => veilleCompanies.id, { onDelete: 'cascade' }),
    establishmentSiret: text('establishment_siret'),
    type: text('type').notNull(),
    effectiveDate: date('effective_date'),
    publicationDate: date('publication_date'),
    detectedAt: timestamp('detected_at', { withTimezone: true }).notNull().defaultNow(),
    sourceKey: text('source_key').notNull(),
    sourceRef: text('source_ref'),
    sourceUrl: text('source_url'),
    /** Empêche d'enregistrer deux fois le même événement. */
    dedupKey: text('dedup_key').notNull().unique(),
    oldValues: jsonb('old_values').$type<Record<string, unknown>>(),
    newValues: jsonb('new_values').$type<Record<string, unknown>>(),
    summary: text('summary'),
    processingStatus: text('processing_status').notNull().default('new'),
    priorityId: uuid('priority_id').references(() => veillePriorities.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    index('veille_events_company_idx').on(t.companyId),
    index('veille_events_type_idx').on(t.type),
    index('veille_events_detected_idx').on(t.detectedAt),
  ],
);

export const veilleEventCampaigns = pgTable(
  'veille_event_campaigns',
  {
    eventId: uuid('event_id')
      .notNull()
      .references(() => veilleEvents.id, { onDelete: 'cascade' }),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => veilleCampaigns.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.campaignId] })],
);

/** Une entreprise peut appartenir à plusieurs campagnes sans être dupliquée. */
export const veilleCompanyCampaigns = pgTable(
  'veille_company_campaigns',
  {
    companyId: uuid('company_id')
      .notNull()
      .references(() => veilleCompanies.id, { onDelete: 'cascade' }),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => veilleCampaigns.id, { onDelete: 'cascade' }),
    firstMatchedAt: timestamp('first_matched_at', { withTimezone: true }).notNull().defaultNow(),
    lastMatchedAt: timestamp('last_matched_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.campaignId] }), index('veille_company_campaigns_campaign_idx').on(t.campaignId)],
);

/** Historique des modifications d'une fiche entreprise. */
export const veilleCompanyHistory = pgTable(
  'veille_company_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => veilleCompanies.id, { onDelete: 'cascade' }),
    field: text('field').notNull(),
    oldValue: text('old_value'),
    newValue: text('new_value'),
    sourceKey: text('source_key').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('veille_company_history_company_idx').on(t.companyId)],
);

/** Connecteurs configurés. Les identifiants sont chiffrés (AES-256-GCM, clé dérivée d'AUTH_SECRET). */
export const veilleSources = pgTable('veille_sources', {
  key: text('key').primaryKey(),
  connector: text('connector').notNull(),
  name: text('name').notNull(),
  enabled: boolean('enabled').notNull().default(false),
  config: jsonb('config').$type<Record<string, string | number | boolean>>().notNull().default({}),
  credentials: text('credentials'),
  lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
  lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
  lastError: text('last_error'),
  lastErrorAt: timestamp('last_error_at', { withTimezone: true }),
  requestCount: integer('request_count').notNull().default(0),
  errorCount: integer('error_count').notNull().default(0),
  resultCount: integer('result_count').notNull().default(0),
  /** Dernières informations de quota communiquées par la source (en-têtes). */
  quota: jsonb('quota').$type<Record<string, string>>(),
  lastTestAt: timestamp('last_test_at', { withTimezone: true }),
  lastTestOk: boolean('last_test_ok'),
  lastTestMessage: text('last_test_message'),
  ...timestamps,
});

export const veilleSourceUsage = pgTable(
  'veille_source_usage',
  {
    sourceKey: text('source_key').notNull(),
    day: date('day').notNull(),
    requests: integer('requests').notNull().default(0),
    errors: integer('errors').notNull().default(0),
    results: integer('results').notNull().default(0),
    durationMs: integer('duration_ms').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.sourceKey, t.day] })],
);

/** File de tâches persistante : reprise après interruption, verrou par bail. */
export const veilleJobs = pgTable(
  'veille_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: veilleJobTypeEnum('type').notNull(),
    status: veilleJobStatusEnum('status').notNull().default('queued'),
    campaignId: uuid('campaign_id').references(() => veilleCampaigns.id, { onDelete: 'set null' }),
    companyId: uuid('company_id').references(() => veilleCompanies.id, { onDelete: 'set null' }),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    /** Point de reprise (curseurs par source, éléments traités). */
    progress: jsonb('progress').$type<Record<string, unknown>>().notNull().default({}),
    result: jsonb('result').$type<Record<string, unknown>>(),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(1),
    runAfter: timestamp('run_after', { withTimezone: true }).notNull().defaultNow(),
    lockedBy: text('locked_by'),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    heartbeatAt: timestamp('heartbeat_at', { withTimezone: true }),
    dedupKey: text('dedup_key'),
    trigger: text('trigger').notNull().default('manual'),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    index('veille_jobs_status_run_idx').on(t.status, t.runAfter),
    index('veille_jobs_created_idx').on(t.createdAt),
    // Un seul traitement actif par clé : évite les doubles exécutions.
    uniqueIndex('veille_jobs_active_dedup_uq')
      .on(t.dedupKey)
      .where(sql`${t.status} in ('queued', 'running', 'paused') and ${t.dedupKey} is not null`),
  ],
);

export const veilleJobLogs = pgTable(
  'veille_job_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    jobId: uuid('job_id').references(() => veilleJobs.id, { onDelete: 'cascade' }),
    level: text('level').notNull().default('info'),
    sourceKey: text('source_key'),
    message: text('message').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('veille_job_logs_job_idx').on(t.jobId), index('veille_job_logs_created_idx').on(t.createdAt)],
);

/** Enrichissement progressif : état par entreprise. */
export const veilleEnrichmentStates = pgTable('veille_enrichment_states', {
  companyId: uuid('company_id')
    .primaryKey()
    .references(() => veilleCompanies.id, { onDelete: 'cascade' }),
  campaignId: uuid('campaign_id').references(() => veilleCampaigns.id, { onDelete: 'set null' }),
  /** Copie du plan appliqué (modifiable pour cette entreprise). */
  plan: jsonb('plan').$type<EnrichmentPlan>().notNull(),
  status: text('status').notNull().default('scheduled'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
  lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
  ...timestamps,
});

export const veilleEnrichmentAttempts = pgTable(
  'veille_enrichment_attempts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => veilleCompanies.id, { onDelete: 'cascade' }),
    jobId: uuid('job_id').references(() => veilleJobs.id, { onDelete: 'set null' }),
    attemptNumber: integer('attempt_number').notNull(),
    sourceKey: text('source_key').notNull(),
    status: text('status').notNull(),
    found: jsonb('found').$type<Record<string, unknown>>(),
    error: text('error'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [index('veille_enrichment_attempts_company_idx').on(t.companyId)],
);

/** Critères de qualification (aucun par défaut). */
export const veilleScoringCriteria = pgTable('veille_scoring_criteria', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  enabled: boolean('enabled').notNull().default(true),
  condition: jsonb('condition').$type<RuleCondition>().notNull(),
  weight: integer('weight').notNull(),
  ...timestamps,
});

/** Seuils : score minimal → niveau de priorité (aucun par défaut). */
export const veilleScoringThresholds = pgTable('veille_scoring_thresholds', {
  id: uuid('id').primaryKey().defaultRandom(),
  minScore: integer('min_score').notNull().unique(),
  priorityId: uuid('priority_id')
    .notNull()
    .references(() => veillePriorities.id, { onDelete: 'cascade' }),
  /** Une entreprise atteignant ce seuil est considérée comme qualifiée. */
  qualifies: boolean('qualifies').notNull().default(true),
  ...timestamps,
});

export const veilleOpportunities = pgTable(
  'veille_opportunities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reference: text('reference').notNull().unique(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => veilleCompanies.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id').references(() => veilleEvents.id, { onDelete: 'set null' }),
    campaignId: uuid('campaign_id').references(() => veilleCampaigns.id, { onDelete: 'set null' }),
    score: integer('score'),
    priorityId: uuid('priority_id').references(() => veillePriorities.id, { onDelete: 'set null' }),
    statusId: uuid('status_id').references(() => veilleOpportunityStatuses.id, { onDelete: 'set null' }),
    notes: text('notes').notNull().default(''),
    transferStatus: text('transfer_status').notNull().default('not_transferred'),
    leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    transferredAt: timestamp('transferred_at', { withTimezone: true }),
    transferredById: uuid('transferred_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('veille_opportunities_event_uq').on(t.companyId, t.eventId).where(sql`${t.eventId} is not null`),
    index('veille_opportunities_company_idx').on(t.companyId),
    index('veille_opportunities_status_idx').on(t.statusId),
    index('veille_opportunities_lead_idx').on(t.leadId),
  ],
);

/** Workers (externe, déclencheur Vercel, exécution manuelle) : suivi depuis le back-office. */
export const veilleWorkers = pgTable('veille_workers', {
  id: text('id').primaryKey(),
  mode: text('mode').notNull(),
  hostname: text('hostname'),
  version: text('version'),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  lastHeartbeatAt: timestamp('last_heartbeat_at', { withTimezone: true }).notNull().defaultNow(),
  jobsProcessed: integer('jobs_processed').notNull().default(0),
  lastError: text('last_error'),
});

/* ───────────────────────── Espace client ───────────────────────── */
/*
 * Comptes assurés (distincts des comptes du back-office), entreprises assurées, contrats,
 * questionnaires de déclaration, sinistres, échanges, fichiers privés, connecteurs partenaires.
 * Aucune donnée métier n'est créée par défaut. Voir docs/espace-client.md.
 */

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

export const clientAccountStatusEnum = pgEnum('client_account_status', ['pending', 'active', 'suspended']);
export const clientTokenPurposeEnum = pgEnum('client_token_purpose', ['activation', 'email_verification', 'password_reset']);
export const claimDeclarationStateEnum = pgEnum('claim_declaration_state', ['draft', 'validated', 'abandoned']);
/** États techniques de transmission : « uncertain » = envoi sans confirmation exploitable (vérification manuelle). */
export const claimTransmissionStateEnum = pgEnum('claim_transmission_state', ['none', 'pending', 'sending', 'confirmed', 'failed', 'uncertain', 'manual']);
export const claimMessageAuthorEnum = pgEnum('claim_message_author', ['system', 'assistant', 'client', 'staff', 'partner']);
export const claimMessageVisibilityEnum = pgEnum('claim_message_visibility', ['client', 'internal']);
export const clientFileKindEnum = pgEnum('client_file_kind', ['contract_document', 'attestation', 'claim_document', 'claim_photo', 'message_attachment', 'other']);
export const documentRequestStatusEnum = pgEnum('document_request_status', ['open', 'received', 'transmitted', 'cancelled']);
export const ecJobStatusEnum = pgEnum('ec_job_status', ['queued', 'running', 'succeeded', 'failed', 'cancelled', 'paused']);

export const clientAccounts = pgTable(
  'client_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull().unique(),
    firstName: text('first_name'),
    lastName: text('last_name'),
    phone: text('phone'),
    /** Null tant que le compte n'est pas activé. */
    passwordHash: text('password_hash'),
    status: clientAccountStatusEnum('status').notNull().default('pending'),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    /** Nouvelle adresse en attente de vérification. */
    pendingEmail: text('pending_email'),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    /** Première connexion réussie (mot de passe temporaire ou définitif). */
    firstLoginAt: timestamp('first_login_at', { withTimezone: true }),
    /** Mot de passe temporaire en place : changement obligatoire avant tout accès. */
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    /** Fin de validité du mot de passe temporaire (seul son hash est stocké, dans password_hash). */
    tempPasswordExpiresAt: timestamp('temp_password_expires_at', { withTimezone: true }),
    passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }),
    /** E-mail de bienvenue (ou d'invitation renvoyée) : none | sending | sent | failed | not_configured */
    welcomeEmailStatus: text('welcome_email_status').notNull().default('none'),
    welcomeEmailSentAt: timestamp('welcome_email_sent_at', { withTimezone: true }),
    welcomeEmailError: text('welcome_email_error'),
    suspendedReason: text('suspended_reason'),
    /** Conseiller référent du cabinet (affectation prioritaire des conversations d'assistance). */
    referentUserId: uuid('referent_user_id').references(() => users.id, { onDelete: 'set null' }),
    /** Rapprochement facultatif avec une demande commerciale existante (sans conversion automatique). */
    leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    notes: text('notes').notNull().default(''),
    ...timestamps,
  },
  (t) => [index('client_accounts_status_idx').on(t.status)],
);

export const clientSessions = pgTable(
  'client_sessions',
  {
    /** SHA-256 du jeton du cookie. */
    id: text('id').primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clientAccounts.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('client_sessions_client_idx').on(t.clientId)],
);

export const clientTokens = pgTable(
  'client_tokens',
  {
    /** SHA-256 du jeton envoyé (jamais stocké en clair). */
    id: text('id').primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clientAccounts.id, { onDelete: 'cascade' }),
    purpose: clientTokenPurposeEnum('purpose').notNull(),
    email: text('email'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('client_tokens_client_idx').on(t.clientId, t.purpose)],
);

export const insuredCompanies = pgTable(
  'insured_companies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    siren: text('siren'),
    siret: text('siret'),
    address: text('address'),
    postalCode: text('postal_code'),
    city: text('city'),
    representative: text('representative'),
    /** Rapprochements facultatifs avec les données commerciales existantes. */
    veilleCompanyId: uuid('veille_company_id').references(() => veilleCompanies.id, { onDelete: 'set null' }),
    leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    notes: text('notes').notNull().default(''),
    ...timestamps,
  },
  (t) => [uniqueIndex('insured_companies_siren_uq').on(t.siren).where(sql`${t.siren} is not null`)],
);

export const clientCompanyLinks = pgTable(
  'client_company_links',
  {
    clientId: uuid('client_id')
      .notNull()
      .references(() => clientAccounts.id, { onDelete: 'cascade' }),
    companyId: uuid('company_id')
      .notNull()
      .references(() => insuredCompanies.id, { onDelete: 'cascade' }),
    role: text('role'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.clientId, t.companyId] })],
);

/** Identifiants d'un client ou d'une entreprise chez un partenaire (plusieurs partenaires possibles). */
export const partnerExternalRefs = pgTable(
  'partner_external_refs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerId: uuid('partner_id')
      .notNull()
      .references(() => partners.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id').references(() => clientAccounts.id, { onDelete: 'cascade' }),
    companyId: uuid('company_id').references(() => insuredCompanies.id, { onDelete: 'cascade' }),
    externalId: text('external_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('partner_external_refs_uq').on(t.partnerId, t.clientId, t.companyId, t.externalId)],
);

export const partnerProducts = pgTable(
  'partner_products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerId: uuid('partner_id')
      .notNull()
      .references(() => partners.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    code: text('code'),
    externalId: text('external_id'),
    /** Type de contrat libre (saisi par l'administrateur). */
    contractType: text('contract_type'),
    insurerName: text('insurer_name'),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (t) => [index('partner_products_partner_idx').on(t.partnerId)],
);

/** Libellés de statuts affichés aux clients (configurables, aucun par défaut). */
export const claimClientStatuses = pgTable('claim_client_statuses', {
  id: uuid('id').primaryKey().defaultRandom(),
  label: text('label').notNull(),
  description: text('description'),
  color: text('color'),
  position: integer('position').notNull().default(0),
  isClosed: boolean('is_closed').notNull().default(false),
  ...timestamps,
});

/** Correspondance entre un statut communiqué par un partenaire et un statut affiché au client. */
export const partnerStatusMappings = pgTable(
  'partner_status_mappings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerId: uuid('partner_id')
      .notNull()
      .references(() => partners.id, { onDelete: 'cascade' }),
    externalCode: text('external_code').notNull(),
    externalLabel: text('external_label'),
    clientStatusId: uuid('client_status_id').references(() => claimClientStatuses.id, { onDelete: 'set null' }),
    /** Le statut externe signifie la clôture du dossier (indiqué par l'administrateur). */
    isClosed: boolean('is_closed').notNull().default(false),
    ...timestamps,
  },
  (t) => [uniqueIndex('partner_status_mappings_uq').on(t.partnerId, t.externalCode)],
);

/** Correspondance entre un champ interne et un champ documenté de l'API du partenaire. */
export const partnerFieldMappings = pgTable(
  'partner_field_mappings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerId: uuid('partner_id')
      .notNull()
      .references(() => partners.id, { onDelete: 'cascade' }),
    /** Opération concernée (ex. submit_claim). */
    operation: text('operation').notNull(),
    /** Questionnaire concerné (null : tous). */
    questionnaireId: uuid('questionnaire_id').references(() => questionnaires.id, { onDelete: 'cascade' }),
    /** answer | claim | contract | client | company | constant */
    source: text('source').notNull(),
    sourceField: text('source_field').notNull(),
    apiField: text('api_field').notNull(),
    dataType: text('data_type').notNull().default('string'),
    format: text('format'),
    transform: jsonb('transform').$type<Record<string, unknown>>().notNull().default({}),
    required: boolean('required').notNull().default(false),
    condition: jsonb('condition').$type<Record<string, unknown>>(),
    position: integer('position').notNull().default(0),
    ...timestamps,
  },
  (t) => [index('partner_field_mappings_partner_idx').on(t.partnerId, t.operation)],
);

export const contracts = pgTable(
  'contracts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => insuredCompanies.id, { onDelete: 'restrict' }),
    /** Client principal (facultatif : l'accès se fait par l'entreprise). */
    clientId: uuid('client_id').references(() => clientAccounts.id, { onDelete: 'set null' }),
    partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'set null' }),
    productId: uuid('product_id').references(() => partnerProducts.id, { onDelete: 'set null' }),
    externalId: text('external_id'),
    number: text('number'),
    insurerName: text('insurer_name'),
    productLabel: text('product_label'),
    contractType: text('contract_type'),
    /** Statut tel que communiqué (partenaire) ou saisi (back-office), sans interprétation. */
    status: text('status'),
    effectiveDate: date('effective_date'),
    expiryDate: date('expiry_date'),
    activities: jsonb('activities').$type<string[]>().notNull().default([]),
    /** Garanties, plafonds et franchises uniquement tels que reçus ou saisis. */
    guarantees: jsonb('guarantees').$type<{ label: string; ceiling?: string | null; deductible?: string | null }[]>().notNull().default([]),
    raw: jsonb('raw').$type<Record<string, unknown>>(),
    source: text('source').notNull().default('manual'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    /** Demande commerciale finalisée à l'origine du contrat (un seul contrat par demande). */
    leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('contracts_partner_external_uq').on(t.partnerId, t.externalId).where(sql`${t.externalId} is not null`),
    uniqueIndex('contracts_lead_uq').on(t.leadId).where(sql`${t.leadId} is not null`),
    index('contracts_company_idx').on(t.companyId),
  ],
);

export const contractHistory = pgTable(
  'contract_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => contracts.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    changes: jsonb('changes').$type<Record<string, { from: unknown; to: unknown }>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('contract_history_contract_idx').on(t.contractId, t.createdAt)],
);

/**
 * Finalisation d'une demande gagnée : une ligne par demande (idempotence), qui relie le
 * compte client, l'entreprise et le contrat créés ou retrouvés, et trace l'e-mail envoyé.
 * Aucune donnée d'authentification n'y est enregistrée.
 */
export const clientOnboardings = pgTable(
  'client_onboardings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    leadId: uuid('lead_id')
      .notNull()
      .unique()
      .references(() => leads.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id').references(() => clientAccounts.id, { onDelete: 'set null' }),
    companyId: uuid('company_id').references(() => insuredCompanies.id, { onDelete: 'set null' }),
    contractId: uuid('contract_id').references(() => contracts.id, { onDelete: 'set null' }),
    /** new_account | existing_account */
    mode: text('mode').notNull(),
    /** completed | identity_check (compte existant à confirmer par le cabinet) */
    status: text('status').notNull(),
    /** welcome | contract_added */
    emailKind: text('email_kind').notNull(),
    /** pending | sending | sent | failed | not_configured */
    emailStatus: text('email_status').notNull().default('pending'),
    emailSentAt: timestamp('email_sent_at', { withTimezone: true }),
    emailError: text('email_error'),
    emailAttempts: integer('email_attempts').notNull().default(0),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [index('client_onboardings_client_idx').on(t.clientId)],
);

export const questionnaires = pgTable('questionnaires', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  description: text('description'),
  active: boolean('active').notNull().default(false),
  /** Ciblage libre : [{ partnerId?, productId?, contractType?, claimType? }] ; vide = aucun ciblage. */
  targets: jsonb('targets').$type<{ partnerId?: string | null; productId?: string | null; contractType?: string | null; claimType?: string | null }[]>().notNull().default([]),
  /** Brouillon en cours d'édition (introMessage, endMessage). */
  draftSettings: jsonb('draft_settings').$type<Record<string, unknown>>().notNull().default({}),
  currentVersionId: uuid('current_version_id'),
  ...timestamps,
});

/** Questions du brouillon : la publication les fige dans une version. */
export const questionnaireQuestions = pgTable(
  'questionnaire_questions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    questionnaireId: uuid('questionnaire_id')
      .notNull()
      .references(() => questionnaires.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    position: integer('position').notNull().default(0),
    type: text('type').notNull(),
    label: text('label').notNull(),
    botMessage: text('bot_message'),
    description: text('description'),
    required: boolean('required').notNull().default(false),
    choices: jsonb('choices').$type<{ value: string; label: string }[]>().notNull().default([]),
    rules: jsonb('rules').$type<unknown[]>().notNull().default([]),
    validation: jsonb('validation').$type<Record<string, unknown>>().notNull().default({}),
    errorMessage: text('error_message'),
    targetField: text('target_field'),
    upload: jsonb('upload').$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps,
  },
  (t) => [uniqueIndex('questionnaire_questions_key_uq').on(t.questionnaireId, t.key)],
);

/** Versions publiées, immuables. */
export const questionnaireVersions = pgTable(
  'questionnaire_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    questionnaireId: uuid('questionnaire_id')
      .notNull()
      .references(() => questionnaires.id, { onDelete: 'restrict' }),
    version: integer('version').notNull(),
    definition: jsonb('definition').$type<Record<string, unknown>>().notNull(),
    publishedById: uuid('published_by_id').references(() => users.id, { onDelete: 'set null' }),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('questionnaire_versions_uq').on(t.questionnaireId, t.version)],
);

export const claims = pgTable(
  'claims',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reference: text('reference').notNull().unique(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clientAccounts.id, { onDelete: 'restrict' }),
    companyId: uuid('company_id').references(() => insuredCompanies.id, { onDelete: 'set null' }),
    contractId: uuid('contract_id').references(() => contracts.id, { onDelete: 'set null' }),
    partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'set null' }),
    questionnaireId: uuid('questionnaire_id').references(() => questionnaires.id, { onDelete: 'set null' }),
    versionId: uuid('version_id').references(() => questionnaireVersions.id, { onDelete: 'restrict' }),
    /** Copie de la définition utilisée (jamais modifiée ensuite). */
    definition: jsonb('definition').$type<Record<string, unknown>>(),
    declarationState: claimDeclarationStateEnum('declaration_state').notNull().default('draft'),
    transmissionState: claimTransmissionStateEnum('transmission_state').notNull().default('none'),
    transmissionError: text('transmission_error'),
    currentQuestionKey: text('current_question_key'),
    progress: jsonb('progress').$type<{ path?: string[]; answered?: number; missing?: string[] }>().notNull().default({}),
    /** Champs alimentés par les questions (choix de l'administrateur). */
    occurredOn: date('occurred_on'),
    summary: text('summary'),
    location: text('location'),
    estimatedAmount: numeric('estimated_amount', { precision: 14, scale: 2 }),
    /** Déclaration validée, figée au moment de la validation. */
    validatedSnapshot: jsonb('validated_snapshot').$type<Record<string, unknown>>(),
    validatedAt: timestamp('validated_at', { withTimezone: true }),
    /** Clé d'idempotence générée à la validation, transmise au partenaire si son API le prévoit. */
    idempotencyKey: uuid('idempotency_key'),
    externalClaimId: text('external_claim_id'),
    partnerStatusCode: text('partner_status_code'),
    partnerStatusLabel: text('partner_status_label'),
    partnerStatusAt: timestamp('partner_status_at', { withTimezone: true }),
    /** Informations communiquées par le partenaire (expertise, décision, indemnisation, clôture), telles que reçues. */
    partnerData: jsonb('partner_data').$type<Record<string, unknown>>(),
    clientStatusId: uuid('client_status_id').references(() => claimClientStatuses.id, { onDelete: 'set null' }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    index('claims_client_idx').on(t.clientId, t.declarationState),
    index('claims_transmission_idx').on(t.transmissionState),
    uniqueIndex('claims_partner_external_uq').on(t.partnerId, t.externalClaimId).where(sql`${t.externalClaimId} is not null`),
  ],
);

export const claimAnswers = pgTable(
  'claim_answers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    claimId: uuid('claim_id')
      .notNull()
      .references(() => claims.id, { onDelete: 'cascade' }),
    questionKey: text('question_key').notNull(),
    value: jsonb('value').$type<unknown>(),
    skipped: boolean('skipped').notNull().default(false),
    ...timestamps,
  },
  (t) => [uniqueIndex('claim_answers_uq').on(t.claimId, t.questionKey)],
);

/** Historique de tous les statuts (déclaration, transmission, partenaire, client) : rien n'est écrasé. */
export const claimStatusHistory = pgTable(
  'claim_status_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    claimId: uuid('claim_id')
      .notNull()
      .references(() => claims.id, { onDelete: 'cascade' }),
    /** declaration | transmission | partner | client */
    kind: text('kind').notNull(),
    fromValue: text('from_value'),
    toValue: text('to_value'),
    label: text('label'),
    /** system | client | staff | partner */
    source: text('source').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('claim_status_history_claim_idx').on(t.claimId, t.createdAt)],
);

export const claimMessages = pgTable(
  'claim_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    claimId: uuid('claim_id')
      .notNull()
      .references(() => claims.id, { onDelete: 'cascade' }),
    author: claimMessageAuthorEnum('author').notNull(),
    visibility: claimMessageVisibilityEnum('visibility').notNull().default('client'),
    /** message | note | status | document_request | confirmation | error */
    kind: text('kind').notNull().default('message'),
    body: text('body').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    clientId: uuid('client_id').references(() => clientAccounts.id, { onDelete: 'set null' }),
    /** Identifiant du message chez le partenaire (dédoublonnage des synchronisations). */
    externalId: text('external_id'),
    /** Transmission au partenaire d'une réponse du client : none | pending | sent | failed | unsupported */
    partnerDelivery: text('partner_delivery').notNull().default('none'),
    partnerDeliveryError: text('partner_delivery_error'),
    documentRequestId: uuid('document_request_id'),
    readByClientAt: timestamp('read_by_client_at', { withTimezone: true }),
    readByStaffAt: timestamp('read_by_staff_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('claim_messages_claim_idx').on(t.claimId, t.createdAt),
    uniqueIndex('claim_messages_external_uq').on(t.claimId, t.externalId).where(sql`${t.externalId} is not null`),
  ],
);

export const claimDocumentRequests = pgTable(
  'claim_document_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    claimId: uuid('claim_id')
      .notNull()
      .references(() => claims.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    /** partner | staff | questionnaire */
    origin: text('origin').notNull(),
    externalId: text('external_id'),
    status: documentRequestStatusEnum('status').notNull().default('open'),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    receivedAt: timestamp('received_at', { withTimezone: true }),
    transmittedAt: timestamp('transmitted_at', { withTimezone: true }),
    transmissionError: text('transmission_error'),
    ...timestamps,
  },
  (t) => [
    index('claim_document_requests_claim_idx').on(t.claimId, t.status),
    uniqueIndex('claim_document_requests_external_uq').on(t.claimId, t.externalId).where(sql`${t.externalId} is not null`),
  ],
);

/** Fichiers privés : jamais publics, servis par une route qui vérifie les droits. */
export const clientFiles = pgTable(
  'client_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: clientFileKindEnum('kind').notNull(),
    clientId: uuid('client_id').references(() => clientAccounts.id, { onDelete: 'set null' }),
    companyId: uuid('company_id').references(() => insuredCompanies.id, { onDelete: 'set null' }),
    contractId: uuid('contract_id').references(() => contracts.id, { onDelete: 'set null' }),
    claimId: uuid('claim_id').references(() => claims.id, { onDelete: 'cascade' }),
    questionKey: text('question_key'),
    documentRequestId: uuid('document_request_id').references(() => claimDocumentRequests.id, { onDelete: 'set null' }),
    messageId: uuid('message_id').references(() => claimMessages.id, { onDelete: 'set null' }),
    title: text('title'),
    filename: text('filename').notNull(),
    contentType: text('content_type').notNull(),
    size: integer('size').notNull(),
    sha256: text('sha256').notNull(),
    /** blob-private | database */
    storage: text('storage').notNull(),
    pathname: text('pathname'),
    /** client | staff | partner | system */
    uploadedBy: text('uploaded_by').notNull(),
    uploadedByUserId: uuid('uploaded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    visibleToClient: boolean('visible_to_client').notNull().default(true),
    externalId: text('external_id'),
    /** Transmission au partenaire : none | pending | sent | failed | unsupported */
    partnerDelivery: text('partner_delivery').notNull().default('none'),
    partnerDeliveryError: text('partner_delivery_error'),
    validFrom: date('valid_from'),
    validUntil: date('valid_until'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('client_files_claim_idx').on(t.claimId),
    index('client_files_contract_idx').on(t.contractId),
    index('client_files_company_idx').on(t.companyId),
  ],
);

/** Contenu des fichiers quand aucun stockage Blob privé n'est configuré. */
export const clientFileBlobs = pgTable('client_file_blobs', {
  fileId: uuid('file_id')
    .primaryKey()
    .references(() => clientFiles.id, { onDelete: 'cascade' }),
  data: bytea('data').notNull(),
});

export const partnerTransmissions = pgTable(
  'partner_transmissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'set null' }),
    claimId: uuid('claim_id').references(() => claims.id, { onDelete: 'cascade' }),
    operation: text('operation').notNull(),
    /** Évite les doubles envois : une clé par opération et par objet. */
    dedupKey: text('dedup_key').notNull(),
    /** pending | sending | confirmed | failed | uncertain | unsupported */
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    request: jsonb('request').$type<Record<string, unknown>>(),
    responseStatus: integer('response_status'),
    response: jsonb('response').$type<unknown>(),
    externalId: text('external_id'),
    error: text('error'),
    triggeredById: uuid('triggered_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('partner_transmissions_dedup_uq').on(t.dedupKey), index('partner_transmissions_claim_idx').on(t.claimId)],
);

export const notificationTemplates = pgTable('notification_templates', {
  event: text('event').primaryKey(),
  inApp: boolean('in_app').notNull().default(true),
  email: boolean('email').notNull().default(false),
  subject: text('subject'),
  body: text('body'),
  ...timestamps,
});

export const clientNotifications = pgTable(
  'client_notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clientAccounts.id, { onDelete: 'cascade' }),
    event: text('event').notNull(),
    title: text('title').notNull(),
    body: text('body'),
    link: text('link'),
    claimId: uuid('claim_id').references(() => claims.id, { onDelete: 'cascade' }),
    /** none | sent | failed | not_configured */
    emailStatus: text('email_status').notNull().default('none'),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('client_notifications_client_idx').on(t.clientId, t.createdAt)],
);

/** File de tâches persistante (transmissions, synchronisations, envois). */
export const ecJobs = pgTable(
  'ec_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: text('type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    dedupKey: text('dedup_key'),
    status: ecJobStatusEnum('status').notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    runAfter: timestamp('run_after', { withTimezone: true }).notNull().defaultNow(),
    lockedBy: text('locked_by'),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    lastError: text('last_error'),
    result: jsonb('result').$type<Record<string, unknown>>(),
    partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'set null' }),
    claimId: uuid('claim_id').references(() => claims.id, { onDelete: 'cascade' }),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    index('ec_jobs_status_idx').on(t.status, t.runAfter),
    uniqueIndex('ec_jobs_active_dedup_uq').on(t.dedupKey).where(sql`${t.dedupKey} is not null and ${t.status} in ('queued', 'running', 'paused')`),
  ],
);

export const ecLogs = pgTable(
  'ec_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    level: text('level').notNull(),
    /** transmission | sync | webhook | job | auth | notification | storage */
    scope: text('scope').notNull(),
    message: text('message').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>(),
    partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'set null' }),
    claimId: uuid('claim_id').references(() => claims.id, { onDelete: 'set null' }),
    jobId: uuid('job_id').references(() => ecJobs.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('ec_logs_created_idx').on(t.createdAt), index('ec_logs_partner_idx').on(t.partnerId, t.createdAt)],
);

/** Dernière synchronisation par partenaire et périmètre (contrats, sinistres). */
export const partnerSyncStates = pgTable(
  'partner_sync_states',
  {
    partnerId: uuid('partner_id')
      .notNull()
      .references(() => partners.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull(),
    lastRunAt: timestamp('last_run_at', { withTimezone: true }),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    lastError: text('last_error'),
    nextRunAt: timestamp('next_run_at', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.partnerId, t.scope] })],
);

/* ───────────────────────── Assistance (chatbot et prise en charge humaine) ───────────────────────── */

export const chatStateEnum = pgEnum('chat_state', [
  'bot_active',
  'clarification_required',
  'human_requested',
  'waiting_assignment',
  'assigned',
  'human_active',
  'waiting_customer',
  'waiting_provider',
  'resolved',
  'closed',
  'archived',
]);
export const chatPriorityEnum = pgEnum('chat_priority', ['low', 'normal', 'high', 'urgent']);
export const chatAuthorEnum = pgEnum('chat_author', ['client', 'visitor', 'bot', 'staff', 'system']);
export const chatKnowledgeStatusEnum = pgEnum('chat_knowledge_status', ['draft', 'pending', 'published', 'to_review', 'disabled', 'archived']);

/** Intentions : ce que l'utilisateur cherche à faire ; les réponses sont portées par les connaissances. */
export const chatIntents = pgTable('chat_intents', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: text('key').notNull().unique(),
  label: text('label').notNull(),
  category: text('category').notNull().default(''),
  subcategory: text('subcategory').notNull().default(''),
  description: text('description').notNull().default(''),
  /** Toujours confier à un conseiller (question complexe, décision humaine). */
  alwaysHuman: boolean('always_human').notNull().default(false),
  /** Scénario déclenché par l'intention (au lieu d'une réponse simple). */
  scenarioId: uuid('scenario_id'),
  active: boolean('active').notNull().default(true),
  matchCount: integer('match_count').notNull().default(0),
  ...timestamps,
});

export const chatKnowledge = pgTable(
  'chat_knowledge',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    intentId: uuid('intent_id').references(() => chatIntents.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    category: text('category').notNull().default(''),
    subcategory: text('subcategory').notNull().default(''),
    /** general | procedure | contractual | tariff | regulatory */
    kind: text('kind').notNull().default('general'),
    questions: jsonb('questions').$type<string[]>().notNull().default([]),
    variants: jsonb('variants').$type<string[]>().notNull().default([]),
    keywords: jsonb('keywords').$type<string[]>().notNull().default([]),
    synonyms: jsonb('synonyms').$type<string[]>().notNull().default([]),
    answer: text('answer').notNull().default(''),
    altAnswers: jsonb('alt_answers').$type<string[]>().notNull().default([]),
    /** all | public | client */
    audience: text('audience').notNull().default('all'),
    /** Conditions d'utilisation (texte interne, non montré au client). */
    conditions: text('conditions').notNull().default(''),
    contractType: text('contract_type').notNull().default(''),
    partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'set null' }),
    source: text('source').notNull().default(''),
    links: jsonb('links').$type<{ label: string; url: string }[]>().notNull().default([]),
    documents: jsonb('documents').$type<{ label: string; url: string }[]>().notNull().default([]),
    validFrom: date('valid_from'),
    validUntil: date('valid_until'),
    reviewAt: date('review_at'),
    status: chatKnowledgeStatusEnum('status').notNull().default('draft'),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    validatorId: uuid('validator_id').references(() => users.id, { onDelete: 'set null' }),
    validatedAt: timestamp('validated_at', { withTimezone: true }),
    version: integer('version').notNull().default(1),
    usageCount: integer('usage_count').notNull().default(0),
    helpfulCount: integer('helpful_count').notNull().default(0),
    unhelpfulCount: integer('unhelpful_count').notNull().default(0),
    /** Ajustement appris (niveau 1), toujours borné par les réglages. */
    boost: integer('boost').notNull().default(0),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index('chat_knowledge_status_idx').on(t.status), index('chat_knowledge_intent_idx').on(t.intentId)],
);

/** Historique des modifications d'une connaissance (rien n'est écrasé). */
export const chatKnowledgeRevisions = pgTable(
  'chat_knowledge_revisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    knowledgeId: uuid('knowledge_id')
      .notNull()
      .references(() => chatKnowledge.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    action: text('action').notNull(),
    snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('chat_knowledge_revisions_idx').on(t.knowledgeId, t.createdAt)],
);

export const chatSynonyms = pgTable('chat_synonyms', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Terme canonique, normalisé (unique). */
  term: text('term').notNull().unique(),
  equivalents: jsonb('equivalents').$type<string[]>().notNull().default([]),
  /** synonym | abbreviation | expression */
  kind: text('kind').notNull().default('synonym'),
  active: boolean('active').notNull().default(true),
  ...timestamps,
});

export const chatScenarios = pgTable('chat_scenarios', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: text('key').notNull().unique(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  /** all | public | client */
  audience: text('audience').notNull().default('all'),
  partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'set null' }),
  contractType: text('contract_type').notNull().default(''),
  /** Brouillon en cours d'édition (la version publiée reste inchangée). */
  draft: jsonb('draft').$type<Record<string, unknown>>().notNull().default({ steps: [] }),
  publishedVersionId: uuid('published_version_id'),
  active: boolean('active').notNull().default(true),
  ...timestamps,
});

/** Versions publiées, figées : une conversation reste sur la version avec laquelle elle a démarré. */
export const chatScenarioVersions = pgTable(
  'chat_scenario_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scenarioId: uuid('scenario_id')
      .notNull()
      .references(() => chatScenarios.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    definition: jsonb('definition').$type<Record<string, unknown>>().notNull(),
    publishedById: uuid('published_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('chat_scenario_versions_uq').on(t.scenarioId, t.version)],
);

export const chatConversations = pgTable(
  'chat_conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reference: text('reference').notNull().unique(),
    /** public (visiteur du site) | client (espace client) */
    channel: text('channel').notNull(),
    clientId: uuid('client_id').references(() => clientAccounts.id, { onDelete: 'cascade' }),
    /** Visiteur : empreinte SHA-256 du jeton de son cookie (jamais le jeton en clair). */
    visitorTokenHash: text('visitor_token_hash'),
    visitorName: text('visitor_name'),
    visitorEmail: text('visitor_email'),
    visitorPhone: text('visitor_phone'),
    contactConsentAt: timestamp('contact_consent_at', { withTimezone: true }),
    state: chatStateEnum('state').notNull().default('bot_active'),
    priority: chatPriorityEnum('priority').notNull().default('normal'),
    subject: text('subject'),
    assignedToId: uuid('assigned_to_id').references(() => users.id, { onDelete: 'set null' }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }),
    /** Numéro du transfert en cours (dédoublonnage des notifications). */
    handoffSeq: integer('handoff_seq').notNull().default(0),
    notifiedSeq: integer('notified_seq').notNull().default(0),
    escalatedSeq: integer('escalated_seq').notNull().default(0),
    handoffReason: text('handoff_reason'),
    handoffNote: text('handoff_note'),
    handoffAt: timestamp('handoff_at', { withTimezone: true }),
    lastIntentKey: text('last_intent_key'),
    lastCategory: text('last_category'),
    lastConfidence: integer('last_confidence'),
    clarifyCount: integer('clarify_count').notNull().default(0),
    failCount: integer('fail_count').notNull().default(0),
    /** Contexte : scénario en cours, propositions en attente, derniers messages utiles. */
    context: jsonb('context').$type<Record<string, unknown>>().notNull().default({}),
    botMessages: integer('bot_messages').notNull().default(0),
    userMessages: integer('user_messages').notNull().default(0),
    staffMessages: integer('staff_messages').notNull().default(0),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }).notNull().defaultNow(),
    lastUserMessageAt: timestamp('last_user_message_at', { withTimezone: true }),
    firstHumanResponseAt: timestamp('first_human_response_at', { withTimezone: true }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolvedBy: text('resolved_by'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    satisfaction: integer('satisfaction'),
    satisfactionComment: text('satisfaction_comment'),
    ipHash: text('ip_hash'),
    ...timestamps,
  },
  (t) => [
    index('chat_conversations_state_idx').on(t.state, t.lastMessageAt),
    index('chat_conversations_assigned_idx').on(t.assignedToId, t.state),
    index('chat_conversations_client_idx').on(t.clientId, t.lastMessageAt),
    index('chat_conversations_visitor_idx').on(t.visitorTokenHash),
  ],
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => chatConversations.id, { onDelete: 'cascade' }),
    author: chatAuthorEnum('author').notNull(),
    /** public : visible du client ; internal : note interne, jamais montrée au client. */
    visibility: text('visibility').notNull().default('public'),
    /** text | note | email | system | file | handoff */
    kind: text('kind').notNull().default('text'),
    body: text('body').notNull(),
    /** Choix proposés, liens, connaissance utilisée, intention, score interne. */
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    authorName: text('author_name'),
    fileId: uuid('file_id').references(() => clientFiles.id, { onDelete: 'set null' }),
    /** Avis du client sur une réponse automatique : 1 utile, -1 inutile (un seul par message). */
    feedback: integer('feedback'),
    readByClientAt: timestamp('read_by_client_at', { withTimezone: true }),
    readByStaffAt: timestamp('read_by_staff_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('chat_messages_conversation_idx').on(t.conversationId, t.createdAt)],
);

/** Historique des affectations et reprises. */
export const chatAssignments = pgTable(
  'chat_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => chatConversations.id, { onDelete: 'cascade' }),
    fromUserId: uuid('from_user_id').references(() => users.id, { onDelete: 'set null' }),
    toUserId: uuid('to_user_id').references(() => users.id, { onDelete: 'set null' }),
    byUserId: uuid('by_user_id').references(() => users.id, { onDelete: 'set null' }),
    /** auto | take | reassign | release */
    kind: text('kind').notNull(),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('chat_assignments_conversation_idx').on(t.conversationId, t.createdAt)],
);

/** Journal d'activité : transitions d'état, actions des collaborateurs, apprentissage, erreurs. */
export const chatEvents = pgTable(
  'chat_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id').references(() => chatConversations.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    fromState: text('from_state'),
    toState: text('to_state'),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    data: jsonb('data').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('chat_events_created_idx').on(t.createdAt), index('chat_events_conversation_idx').on(t.conversationId, t.createdAt)],
);

/** Questions non comprises, ambiguës, sans réponse ou jugées insatisfaisantes (textes anonymisés). */
export const chatUnresolved = pgTable(
  'chat_unresolved',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Texte normalisé (dédoublonnage des questions récurrentes). */
    normalized: text('normalized').notNull(),
    /** not_understood | ambiguous | no_answer | unhelpful */
    kind: text('kind').notNull(),
    sample: text('sample').notNull(),
    occurrences: integer('occurrences').notNull().default(1),
    bestIntentKey: text('best_intent_key'),
    bestScore: integer('best_score'),
    lastConversationId: uuid('last_conversation_id').references(() => chatConversations.id, { onDelete: 'set null' }),
    /** open | linked | ignored | converted */
    status: text('status').notNull().default('open'),
    linkedKnowledgeId: uuid('linked_knowledge_id').references(() => chatKnowledge.id, { onDelete: 'set null' }),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('chat_unresolved_uq').on(t.normalized, t.kind), index('chat_unresolved_status_idx').on(t.status, t.lastSeenAt)],
);

/** Propositions d'apprentissage soumises à validation humaine. */
export const chatProposals = pgTable(
  'chat_proposals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** variant | synonym | knowledge | answer_change | intent */
    kind: text('kind').notNull(),
    /** pending | approved | rejected */
    status: text('status').notNull().default('pending'),
    /** Clé de dédoublonnage (ex. connaissance + formulation normalisée). */
    dedupKey: text('dedup_key').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    knowledgeId: uuid('knowledge_id').references(() => chatKnowledge.id, { onDelete: 'cascade' }),
    sourceConversationId: uuid('source_conversation_id').references(() => chatConversations.id, { onDelete: 'set null' }),
    /** Conversations distinctes ayant confirmé la proposition (niveau 1). */
    support: integer('support').notNull().default(1),
    supportConversations: jsonb('support_conversations').$type<string[]>().notNull().default([]),
    proposedById: uuid('proposed_by_id').references(() => users.id, { onDelete: 'set null' }),
    reviewedById: uuid('reviewed_by_id').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: text('review_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('chat_proposals_dedup_uq').on(t.kind, t.dedupKey), index('chat_proposals_status_idx').on(t.status, t.createdAt)],
);

export const chatEmailTemplates = pgTable('chat_email_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: text('key').notNull().unique(),
  label: text('label').notNull(),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  active: boolean('active').notNull().default(true),
  ...timestamps,
});

/** E-mails envoyés au client depuis une conversation (statut : accepté par le service d'envoi, pas « distribué »). */
export const chatEmails = pgTable(
  'chat_emails',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => chatConversations.id, { onDelete: 'cascade' }),
    toEmail: text('to_email').notNull(),
    subject: text('subject').notNull(),
    body: text('body').notNull(),
    templateKey: text('template_key'),
    /** sending | sent | failed | not_configured */
    status: text('status').notNull().default('sending'),
    error: text('error'),
    attachments: jsonb('attachments').$type<{ fileId: string; filename: string }[]>().notNull().default([]),
    sentById: uuid('sent_by_id').references(() => users.id, { onDelete: 'set null' }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('chat_emails_conversation_idx').on(t.conversationId, t.createdAt)],
);

/** Collaborateurs de l'assistance : nom affiché, spécialités, disponibilité, charge maximale. */
export const chatAgents = pgTable('chat_agents', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  displayName: text('display_name').notNull().default(''),
  specialties: jsonb('specialties').$type<string[]>().notNull().default([]),
  available: boolean('available').notNull().default(true),
  maxActive: integer('max_active').notNull().default(0),
  receivesEmails: boolean('receives_emails').notNull().default(true),
  lastAssignedAt: timestamp('last_assigned_at', { withTimezone: true }),
  ...timestamps,
});

export type ChatIntent = typeof chatIntents.$inferSelect;
export type ChatKnowledge = typeof chatKnowledge.$inferSelect;
export type ChatConversation = typeof chatConversations.$inferSelect;
export type ChatMessage = typeof chatMessages.$inferSelect;
export type ChatScenario = typeof chatScenarios.$inferSelect;
export type ChatProposal = typeof chatProposals.$inferSelect;
export type ChatAgent = typeof chatAgents.$inferSelect;

export type ClientAccount = typeof clientAccounts.$inferSelect;
export type InsuredCompany = typeof insuredCompanies.$inferSelect;
export type Partner = typeof partners.$inferSelect;
export type Contract = typeof contracts.$inferSelect;
export type ClientOnboarding = typeof clientOnboardings.$inferSelect;
export type Claim = typeof claims.$inferSelect;
export type ClaimMessage = typeof claimMessages.$inferSelect;
export type ClientFile = typeof clientFiles.$inferSelect;
export type EcJob = typeof ecJobs.$inferSelect;

export interface DeclaredActivity {
  description: string;
  codeApe?: string | null;
  startDate?: string | null;
  principal?: boolean;
  source: string;
}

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

export type LeadOrigin = (typeof leadOriginEnum.enumValues)[number];
export type VeilleCampaign = typeof veilleCampaigns.$inferSelect;
export type VeilleCompany = typeof veilleCompanies.$inferSelect;
export type VeilleEvent = typeof veilleEvents.$inferSelect;
export type VeilleContact = typeof veilleContacts.$inferSelect;
export type VeilleJob = typeof veilleJobs.$inferSelect;
export type VeilleOpportunity = typeof veilleOpportunities.$inferSelect;
export type VeilleSource = typeof veilleSources.$inferSelect;

/* ───────────────────────── Emailing & Prospection ───────────────────────── */

export const mailCampaignStatusEnum = pgEnum('mail_campaign_status', ['draft', 'scheduled', 'active', 'paused', 'waiting_quota', 'completed', 'cancelled', 'error']);
export const mailMessageStatusEnum = pgEnum('mail_message_status', [
  'pending',
  'processing',
  'accepted',
  'delivered',
  'delayed',
  'bounced',
  'failed',
  'complained',
  'unsubscribed',
  'cancelled',
  'uncertain',
]);

/** Contacts de prospection : un contact existe une seule fois et peut appartenir à plusieurs listes. */
export const mailContacts = pgTable(
  'mail_contacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    civility: text('civility'),
    lastName: text('last_name'),
    firstName: text('first_name'),
    companyName: text('company_name'),
    commercialName: text('commercial_name'),
    jobTitle: text('job_title'),
    email: text('email'),
    /** Adresse normalisée (minuscules, sans espaces) : clé de dédoublonnage. */
    emailNormalized: text('email_normalized'),
    phone: text('phone'),
    siren: text('siren'),
    siret: text('siret'),
    nafCode: text('naf_code'),
    activity: text('activity'),
    address: text('address'),
    postalCode: text('postal_code'),
    city: text('city'),
    department: text('department'),
    website: text('website'),
    source: text('source'),
    collectedAt: date('collected_at'),
    /** unknown | opt_in | legitimate_interest | refused */
    consentStatus: text('consent_status').notNull().default('unknown'),
    consentProof: text('consent_proof'),
    consentAt: timestamp('consent_at', { withTimezone: true }),
    /** active | unsubscribed | bounced | complained | excluded | invalid */
    status: text('status').notNull().default('active'),
    unsubscribedAt: timestamp('unsubscribed_at', { withTimezone: true }),
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    notes: text('notes').notNull().default(''),
    customFields: jsonb('custom_fields').$type<Record<string, string>>().notNull().default({}),
    lastSentAt: timestamp('last_sent_at', { withTimezone: true }),
    sentCount: integer('sent_count').notNull().default(0),
    /** Rattachements fiables aux fiches existantes (SIREN identique, adresse e-mail identique). */
    veilleCompanyId: uuid('veille_company_id').references(() => veilleCompanies.id, { onDelete: 'set null' }),
    leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    importId: uuid('import_id'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('mail_contacts_email_uq').on(t.emailNormalized),
    index('mail_contacts_siret_idx').on(t.siret),
    index('mail_contacts_siren_idx').on(t.siren),
    index('mail_contacts_status_idx').on(t.status),
    index('mail_contacts_dept_idx').on(t.department),
    index('mail_contacts_veille_idx').on(t.veilleCompanyId),
    index('mail_contacts_lead_idx').on(t.leadId),
  ],
);

/** Champs personnalisés dynamiques (valeurs stockées dans mail_contacts.custom_fields). */
export const mailCustomFields = pgTable('mail_custom_fields', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: text('key').notNull().unique(),
  label: text('label').notNull(),
  /** text | number | date | url */
  type: text('type').notNull().default('text'),
  fallback: text('fallback').notNull().default(''),
  position: integer('position').notNull().default(0),
  active: boolean('active').notNull().default(true),
  ...timestamps,
});

export const mailLists = pgTable('mail_lists', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  description: text('description').notNull().default(''),
  /** manual | dynamic */
  kind: text('kind').notNull().default('manual'),
  criteria: jsonb('criteria').$type<Record<string, unknown>>().notNull().default({}),
  ...timestamps,
});

export const mailListMembers = pgTable(
  'mail_list_members',
  {
    listId: uuid('list_id')
      .notNull()
      .references(() => mailLists.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => mailContacts.id, { onDelete: 'cascade' }),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.listId, t.contactId] }), index('mail_list_members_contact_idx').on(t.contactId)],
);

/** Importations : fichier analysé (lignes conservées jusqu'à la validation), correspondances, rapport. */
export const mailImports = pgTable(
  'mail_imports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    filename: text('filename').notNull(),
    format: text('format').notNull(),
    encoding: text('encoding'),
    delimiter: text('delimiter'),
    sheets: jsonb('sheets').$type<string[]>().notNull().default([]),
    sheet: text('sheet'),
    /** Lignes brutes de chaque feuille, effacées après la validation (minimisation). */
    raw: jsonb('raw').$type<Record<string, string[][]>>(),
    headerRow: integer('header_row').notNull().default(0),
    mapping: jsonb('mapping').$type<Record<string, string>>().notNull().default({}),
    options: jsonb('options').$type<Record<string, unknown>>().notNull().default({}),
    /** draft | completed | failed | cancelled */
    status: text('status').notNull().default('draft'),
    report: jsonb('report').$type<Record<string, unknown>>(),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index('mail_imports_created_idx').on(t.createdAt)],
);

export const mailTemplates = pgTable('mail_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  subject: text('subject').notNull().default(''),
  html: text('html').notNull().default(''),
  text: text('text').notNull().default(''),
  /** draft | active | inactive */
  status: text('status').notNull().default('draft'),
  currentVersion: integer('current_version').notNull().default(0),
  ...timestamps,
});

/** Versions figées d'un modèle : une campagne lancée garde la version qui lui a été affectée. */
export const mailTemplateVersions = pgTable(
  'mail_template_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    templateId: uuid('template_id')
      .notNull()
      .references(() => mailTemplates.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    subject: text('subject').notNull(),
    html: text('html').notNull(),
    text: text('text').notNull(),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('mail_template_versions_uq').on(t.templateId, t.version)],
);

export const mailCampaigns = pgTable(
  'mail_campaigns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    templateId: uuid('template_id').references(() => mailTemplates.id, { onDelete: 'set null' }),
    /** Version figée à l'activation. */
    templateVersionId: uuid('template_version_id').references(() => mailTemplateVersions.id, { onDelete: 'restrict' }),
    providerKey: text('provider_key').notNull().default('resend'),
    fromName: text('from_name').notNull().default(''),
    fromEmail: text('from_email').notNull().default(''),
    replyTo: text('reply_to').notNull().default(''),
    startAt: timestamp('start_at', { withTimezone: true }),
    endAt: timestamp('end_at', { withTimezone: true }),
    /** Jours ISO autorisés (1 = lundi … 7 = dimanche). Vide : jours de la configuration. */
    sendDays: integer('send_days').array().notNull().default(sql`'{}'::integer[]`),
    /** Plage horaire « HH:MM » (vide : plage de la configuration). */
    windowStart: text('window_start').notNull().default(''),
    windowEnd: text('window_end').notNull().default(''),
    dailyLimit: integer('daily_limit'),
    priority: integer('priority').notNull().default(0),
    status: mailCampaignStatusEnum('status').notNull().default('draft'),
    /** Motif de suspension : quota (reprise automatique), configuration, conformité, manuel. */
    pauseReason: text('pause_reason'),
    lastError: text('last_error'),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    confirmedById: uuid('confirmed_by_id').references(() => users.id, { onDelete: 'set null' }),
    audienceBuiltAt: timestamp('audience_built_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [index('mail_campaigns_status_idx').on(t.status)],
);

export const mailCampaignLists = pgTable(
  'mail_campaign_lists',
  {
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => mailCampaigns.id, { onDelete: 'cascade' }),
    listId: uuid('list_id')
      .notNull()
      .references(() => mailLists.id, { onDelete: 'restrict' }),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.listId] })],
);

/** File d'attente persistante et historique individuel de chaque e-mail. */
export const mailMessages = pgTable(
  'mail_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** campaign | test */
    kind: text('kind').notNull().default('campaign'),
    campaignId: uuid('campaign_id').references(() => mailCampaigns.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id').references(() => mailContacts.id, { onDelete: 'set null' }),
    toEmail: text('to_email').notNull(),
    toEmailNormalized: text('to_email_normalized').notNull(),
    templateVersionId: uuid('template_version_id').references(() => mailTemplateVersions.id, { onDelete: 'set null' }),
    providerKey: text('provider_key').notNull(),
    /** Contenu personnalisé figé au premier essai : les nouvelles tentatives envoient exactement le même message. */
    subject: text('subject'),
    html: text('html'),
    text: text('text'),
    status: mailMessageStatusEnum('status').notNull().default('pending'),
    /** Clé d'idempotence stable transmise au fournisseur à chaque tentative. */
    idempotencyKey: text('idempotency_key').notNull().unique(),
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }).notNull().defaultNow(),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
    firstAttemptAt: timestamp('first_attempt_at', { withTimezone: true }),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    providerMessageId: text('provider_message_id'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    lockedBy: text('locked_by'),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    /** Jour métier (fuseau de la configuration) et jour fournisseur des quotas réservés. */
    quotaDay: text('quota_day'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('mail_messages_campaign_email_uq').on(t.campaignId, t.toEmailNormalized),
    uniqueIndex('mail_messages_provider_uq').on(t.providerKey, t.providerMessageId),
    index('mail_messages_queue_idx').on(t.status, t.nextAttemptAt),
    index('mail_messages_campaign_idx').on(t.campaignId, t.status),
    index('mail_messages_contact_idx').on(t.contactId),
    index('mail_messages_email_idx').on(t.toEmailNormalized),
  ],
);

/** Événements reçus des fournisseurs (webhooks), dédupliqués par identifiant. */
export const mailEvents = pgTable(
  'mail_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    providerKey: text('provider_key').notNull(),
    eventId: text('event_id').notNull(),
    type: text('type').notNull(),
    messageId: uuid('message_id').references(() => mailMessages.id, { onDelete: 'set null' }),
    providerMessageId: text('provider_message_id'),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    occurredAt: timestamp('occurred_at', { withTimezone: true }),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('mail_events_uq').on(t.providerKey, t.eventId), index('mail_events_message_idx').on(t.messageId)],
);

/** Liste d'exclusion globale (désinscriptions, rejets définitifs, plaintes, oppositions). */
export const mailSuppressions = pgTable('mail_suppressions', {
  id: uuid('id').primaryKey().defaultRandom(),
  emailNormalized: text('email_normalized').notNull().unique(),
  /** unsubscribed | bounced | complained | manual | opposition | provider */
  reason: text('reason').notNull(),
  source: text('source').notNull().default(''),
  note: text('note').notNull().default(''),
  contactId: uuid('contact_id').references(() => mailContacts.id, { onDelete: 'set null' }),
  createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Compteurs de quotas réservés (clé : portée + jour ou mois). Mis à jour sous verrou transactionnel. */
export const mailQuotaCounters = pgTable('mail_quota_counters', {
  key: text('key').primaryKey(),
  count: integer('count').notNull().default(0),
  /** Consommation constatée chez le fournisseur (en-têtes de réponse), envois hors module compris. */
  observed: integer('observed'),
  exhausted: boolean('exhausted').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Fournisseurs d'envoi : secrets chiffrés (AES-256-GCM, clé maîtresse hors base). */
export const mailProviders = pgTable('mail_providers', {
  key: text('key').primaryKey(),
  active: boolean('active').notNull().default(false),
  apiKeyEncrypted: text('api_key_encrypted'),
  apiKeyHint: text('api_key_hint'),
  webhookSecretEncrypted: text('webhook_secret_encrypted'),
  domain: text('domain').notNull().default(''),
  fromName: text('from_name').notNull().default(''),
  fromEmail: text('from_email').notNull().default(''),
  replyTo: text('reply_to').notNull().default(''),
  /** Plafonds du forfait souscrit (0 : pas de plafond quotidien). */
  planDailyCap: integer('plan_daily_cap').notNull().default(100),
  planMonthlyCap: integer('plan_monthly_cap').notNull().default(3000),
  lastTestAt: timestamp('last_test_at', { withTimezone: true }),
  lastTestOk: boolean('last_test_ok'),
  lastTestMessage: text('last_test_message'),
  ...timestamps,
});

/** Journal des actions sensibles du module (clés, activations, exclusions). */
export const mailAudit = pgTable(
  'mail_audit',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    action: text('action').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    target: text('target'),
    data: jsonb('data').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('mail_audit_created_idx').on(t.createdAt)],
);

export type MailContact = typeof mailContacts.$inferSelect;
export type MailList = typeof mailLists.$inferSelect;
export type MailImport = typeof mailImports.$inferSelect;
export type MailTemplate = typeof mailTemplates.$inferSelect;
export type MailTemplateVersion = typeof mailTemplateVersions.$inferSelect;
export type MailCampaign = typeof mailCampaigns.$inferSelect;
export type MailMessage = typeof mailMessages.$inferSelect;
export type MailCustomField = typeof mailCustomFields.$inferSelect;
export type MailProviderRow = typeof mailProviders.$inferSelect;
export type MailCampaignStatus = (typeof mailCampaignStatusEnum.enumValues)[number];
export type MailMessageStatus = (typeof mailMessageStatusEnum.enumValues)[number];
