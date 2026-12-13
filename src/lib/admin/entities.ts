import 'server-only';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { asc } from 'drizzle-orm';
import { z } from 'zod';
import type { PgTable } from 'drizzle-orm/pg-core';
import { db } from '@/lib/db';
import { articles, faqItems, pages, products, redirects, testimonials, tradeCategories, trades } from '@/lib/db/schema';
import { BLOCK_TYPES } from '@/lib/blocks/types';
import type { Permission } from '@/lib/auth/permissions';
import type { EditorField } from './editor-types';
import { isSafeHref } from '@/lib/security/safe-href';

/* ───────── Schémas communs ───────── */

const text = (max = 300) => z.string().trim().max(max).catch('');
const required = (label: string, max = 300) => z.string({ error: `${label} : obligatoire.` }).trim().min(1, { error: `${label} : obligatoire.` }).max(max);
const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { error: 'Adresse (slug) : lettres minuscules, chiffres et tirets uniquement.' })
  .max(120);
const pageSlug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^([a-z0-9]+(?:-[a-z0-9]+)*)(\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/, { error: 'Adresse : minuscules, chiffres, tirets et « / ».' })
  .max(200)
  .refine((s) => !/^(admin|api|assurance|_next)(\/|$)/.test(s) && !/^(metiers|guides)\//.test(s), { error: 'Cette adresse est réservée par le site.' });
const imageUrl = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => v === '' || v.startsWith('/') || /^https:\/\//.test(v), { error: 'Image : URL https ou chemin commençant par /.' })
  .catch('');
const status = z.enum(['draft', 'published']).catch('draft');
const position = z.coerce.number().int().min(0).max(10000).catch(0);
const isoDate = z
  .string()
  .optional()
  .transform((v) => (v ? new Date(v) : null))
  .refine((d) => d === null || !Number.isNaN(d.getTime()), { error: 'Date invalide.' });

const sections = z
  .array(
    z.object({
      id: z.string().max(40),
      type: z.enum(BLOCK_TYPES),
      hidden: z.boolean().optional(),
      data: z.record(z.string(), z.unknown()),
    }),
  )
  .max(60)
  .catch([]);

const seoSchema = {
  seoTitle: text(200),
  seoDescription: text(400),
  ogImage: imageUrl,
  noindex: z.boolean().catch(false),
};

const seoFields: EditorField[] = [
  { kind: 'text', key: 'seoTitle', label: 'Titre SEO', help: 'Environ 50 à 60 caractères. Vide = titre de la page.' },
  { kind: 'textarea', key: 'seoDescription', label: 'Meta description', rows: 2, help: 'Environ 150 caractères.' },
  { kind: 'image', key: 'ogImage', label: 'Image de partage (1200×630)' },
  { kind: 'boolean', key: 'noindex', label: 'Ne pas indexer cette page' },
];

const statusField: EditorField = {
  kind: 'select',
  key: 'status',
  label: 'Statut',
  options: [
    { value: 'draft', label: 'Brouillon' },
    { value: 'published', label: 'Publié' },
  ],
};

/* ───────── Registre ───────── */

export interface ListColumn {
  label: string;
  value: (row: any) => string;
  kind?: 'status' | 'bool' | 'date';
}

export interface EntityConfig {
  key: string;
  label: string;
  singular: string;
  description: string;
  permission: Permission;
  table: PgTable;
  orderBy: () => any[];
  columns: ListColumn[];
  fields: (row: any | null) => Promise<EditorField[]>;
  schema: z.ZodType<Record<string, unknown>>;
  defaults: Record<string, unknown>;
  toEditor?: (row: any) => Record<string, unknown>;
  /** Règles métier : retourne la liste des problèmes bloquants. */
  check?: (data: any, existing: any | null) => string[];
  /** Transformation finale avant écriture (ex. slug figé). */
  prepare?: (data: any, existing: any | null) => Record<string, unknown>;
  canDelete?: (row: any) => string | null;
  publicPath?: (row: any) => string | null;
}

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d ? String(d) : '');

export const ENTITIES: Record<string, EntityConfig> = {
  pages: {
    key: 'pages',
    label: 'Pages',
    singular: 'page',
    description: 'Pages du site composées de sections (accueil, devis, pages légales, pages libres).',
    permission: 'content:write',
    table: pages,
    orderBy: () => [asc(pages.slug)],
    columns: [
      { label: 'Titre', value: (r) => r.title },
      { label: 'Adresse', value: (r) => `/${r.slug}` },
      { label: 'Statut', value: (r) => r.status, kind: 'status' },
      { label: 'Modifiée', value: (r) => iso(r.updatedAt), kind: 'date' },
    ],
    fields: async (row) => [
      { kind: 'text', key: 'title', label: 'Titre de la page' },
      row?.system
        ? { kind: 'text', key: 'slugInfo', label: 'Adresse (page système, non modifiable)', help: `/${row.slug}` }
        : { kind: 'text', key: 'slug', label: 'Adresse', help: 'Ex. « assurance-dommages-ouvrage ». Sans barre initiale.' },
      statusField,
      { kind: 'sections', key: 'sections', label: 'Sections', help: 'Ordonnez, masquez et modifiez les sections de la page.' },
      ...seoFields,
    ],
    schema: z.object({ title: required('Titre', 200), slug: z.string().optional(), status, sections, ...seoSchema }),
    defaults: { title: '', slug: '', status: 'draft', sections: [], noindex: false },
    prepare: (data, existing) => {
      if (existing?.system) return { ...data, slug: existing.slug };
      const parsed = pageSlug.safeParse(data.slug ?? '');
      return { ...data, slug: parsed.success ? parsed.data : '__invalid__' };
    },
    check: (data, existing) => (existing?.system ? [] : data.slug === '__invalid__' || !data.slug ? ['Adresse invalide ou réservée (minuscules, chiffres, tirets).'] : []),
    canDelete: (row) => (row.system ? 'Les pages système ne peuvent pas être supprimées (vous pouvez les dépublier).' : null),
    publicPath: (row) => `/${row.slug}`,
  },

  offres: {
    key: 'offres',
    label: 'Offres d’assurance',
    singular: 'offre',
    description: 'Produits présentés (décennale, RC Pro…). Ne décrivez que des garanties vérifiées auprès des assureurs.',
    permission: 'content:write',
    table: products,
    orderBy: () => [asc(products.position), asc(products.name)],
    columns: [
      { label: 'Nom', value: (r) => r.name },
      { label: 'Adresse', value: (r) => `/assurance/${r.slug}` },
      { label: 'Statut', value: (r) => r.status, kind: 'status' },
    ],
    fields: async () => [
      { kind: 'text', key: 'name', label: 'Nom' },
      { kind: 'text', key: 'slug', label: 'Adresse', help: 'Page publiée sous /assurance/…' },
      statusField,
      { kind: 'number', key: 'position', label: 'Ordre d’affichage', min: 0 },
      { kind: 'textarea', key: 'shortDescription', label: 'Description courte', rows: 3 },
      { kind: 'image', key: 'image', label: 'Illustration' },
      {
        kind: 'list',
        key: 'guarantees',
        label: 'Garanties présentées',
        itemLabel: 'Garantie',
        titleKey: 'title',
        fields: [
          { kind: 'text', key: 'title', label: 'Intitulé' },
          { kind: 'textarea', key: 'description', label: 'Description', rows: 3 },
        ],
      },
      { kind: 'markdown', key: 'content', label: 'Contenu détaillé (Markdown)', rows: 16 },
      { kind: 'sections', key: 'sections', label: 'Sections supplémentaires (bas de page)' },
      ...seoFields,
    ],
    schema: z.object({
      name: required('Nom', 200),
      slug,
      status,
      position,
      shortDescription: text(1000),
      image: imageUrl,
      guarantees: z.array(z.object({ title: text(200), description: text(2000) })).max(30).catch([]).transform((g) => g.filter((x) => x.title)),
      content: text(50000),
      sections,
      ...seoSchema,
    }),
    defaults: { name: '', slug: '', status: 'draft', position: 0, guarantees: [], content: '', sections: [] },
    publicPath: (row) => `/assurance/${row.slug}`,
  },

  metiers: {
    key: 'metiers',
    label: 'Métiers',
    singular: 'métier',
    description: 'Activités BTP : pages métier, liste du formulaire et présélection par code NAF.',
    permission: 'content:write',
    table: trades,
    orderBy: () => [asc(trades.position), asc(trades.name)],
    columns: [
      { label: 'Métier', value: (r) => r.name },
      { label: 'Codes NAF', value: (r) => (r.nafCodes ?? []).join(', ') },
      { label: 'Accueil', value: (r) => (r.showOnHome ? 'oui' : 'non'), kind: 'bool' },
      { label: 'Statut', value: (r) => r.status, kind: 'status' },
    ],
    fields: async () => {
      const cats = await db.select().from(tradeCategories).orderBy(asc(tradeCategories.position));
      return [
        { kind: 'text', key: 'name', label: 'Nom du métier', help: 'Affiché dans la liste du formulaire de devis.' },
        { kind: 'text', key: 'slug', label: 'Adresse', help: 'Page publiée sous /metiers/…' },
        statusField,
        { kind: 'select', key: 'categoryId', label: 'Catégorie', options: cats.map((c) => ({ value: c.id, label: c.name })) },
        { kind: 'boolean', key: 'showOnHome', label: 'Mis en avant sur l’accueil' },
        { kind: 'number', key: 'position', label: 'Ordre d’affichage', min: 0 },
        { kind: 'strings', key: 'nafCodes', label: 'Codes NAF / APE (un par ligne, ex. 43.99C)', help: 'Après une recherche SIREN, le métier est présélectionné si le code correspond.' },
        { kind: 'textarea', key: 'shortDescription', label: 'Description courte', rows: 2 },
        { kind: 'image', key: 'image', label: 'Illustration' },
        { kind: 'markdown', key: 'content', label: 'Contenu de la page (Markdown)', rows: 14, help: 'N’indiquez aucun critère d’acceptation ou tarif non confirmé par un assureur.' },
        { kind: 'sections', key: 'sections', label: 'Sections supplémentaires' },
        ...seoFields,
      ];
    },
    schema: z.object({
      name: required('Nom', 120),
      slug,
      status,
      categoryId: z.string().optional().transform((v) => (v && z.uuid().safeParse(v).success ? v : null)),
      showOnHome: z.boolean().catch(false),
      position,
      nafCodes: z.array(z.string().trim().toUpperCase()).max(20).catch([]).refine((a) => a.every((c) => /^\d{2}\.\d{2}[A-Z]$/.test(c)), { error: 'Codes NAF au format 43.99C.' }),
      shortDescription: text(500),
      image: imageUrl,
      content: text(50000),
      sections,
      ...seoSchema,
    }),
    defaults: { name: '', slug: '', status: 'draft', showOnHome: true, position: 0, nafCodes: [], content: '', sections: [] },
    toEditor: (r) => ({ ...r, categoryId: r.categoryId ?? '' }),
    publicPath: (row) => `/metiers/${row.slug}`,
  },

  categories: {
    key: 'categories',
    label: 'Catégories de métiers',
    singular: 'catégorie',
    description: 'Regroupements affichés sur la page « Métiers ».',
    permission: 'content:write',
    table: tradeCategories,
    orderBy: () => [asc(tradeCategories.position), asc(tradeCategories.name)],
    columns: [
      { label: 'Catégorie', value: (r) => r.name },
      { label: 'Description', value: (r) => r.description },
    ],
    fields: async () => [
      { kind: 'text', key: 'name', label: 'Nom' },
      { kind: 'text', key: 'slug', label: 'Identifiant' },
      { kind: 'textarea', key: 'description', label: 'Description', rows: 2 },
      { kind: 'number', key: 'position', label: 'Ordre', min: 0 },
    ],
    schema: z.object({ name: required('Nom', 120), slug, description: text(500), position }),
    defaults: { name: '', slug: '', description: '', position: 0 },
  },

  guides: {
    key: 'guides',
    label: 'Guides',
    singular: 'article',
    description: 'Articles et guides publiés sous /guides.',
    permission: 'content:write',
    table: articles,
    orderBy: () => [asc(articles.status), asc(articles.title)],
    columns: [
      { label: 'Titre', value: (r) => r.title },
      { label: 'Publication', value: (r) => iso(r.publishedAt), kind: 'date' },
      { label: 'Statut', value: (r) => r.status, kind: 'status' },
    ],
    fields: async () => [
      { kind: 'text', key: 'title', label: 'Titre' },
      { kind: 'text', key: 'slug', label: 'Adresse', help: 'Publié sous /guides/…' },
      statusField,
      { kind: 'datetime', key: 'publishedAt', label: 'Date de publication', help: 'Un article daté dans le futur reste invisible jusqu’à cette date.' },
      { kind: 'text', key: 'authorName', label: 'Auteur' },
      { kind: 'textarea', key: 'excerpt', label: 'Chapeau / résumé', rows: 3 },
      { kind: 'image', key: 'coverImage', label: 'Image de couverture' },
      { kind: 'markdown', key: 'content', label: 'Contenu (Markdown)', rows: 22 },
      ...seoFields,
    ],
    schema: z.object({
      title: required('Titre', 200),
      slug,
      status,
      publishedAt: isoDate,
      authorName: text(120),
      excerpt: text(1000),
      coverImage: imageUrl,
      content: text(100000),
      ...seoSchema,
    }),
    defaults: { title: '', slug: '', status: 'draft', content: '', publishedAt: '' },
    toEditor: (r) => ({ ...r, publishedAt: iso(r.publishedAt) }),
    prepare: (data) => ({ ...data, publishedAt: data.status === 'published' && !data.publishedAt ? new Date() : data.publishedAt }),
    publicPath: (row) => `/guides/${row.slug}`,
  },

  faq: {
    key: 'faq',
    label: 'Questions fréquentes',
    singular: 'question',
    description: 'Questions affichées par les blocs FAQ, filtrées par groupe.',
    permission: 'content:write',
    table: faqItems,
    orderBy: () => [asc(faqItems.position), asc(faqItems.createdAt)],
    columns: [
      { label: 'Question', value: (r) => r.question },
      { label: 'Groupes', value: (r) => (r.groups ?? []).join(', ') },
      { label: 'Publiée', value: (r) => (r.published ? 'published' : 'draft'), kind: 'status' },
    ],
    fields: async () => [
      { kind: 'text', key: 'question', label: 'Question' },
      { kind: 'textarea', key: 'answer', label: 'Réponse', rows: 5 },
      { kind: 'strings', key: 'groups', label: 'Groupes (un par ligne)', help: 'Ex. accueil, faq, devis, decennale, rc-pro.' },
      { kind: 'number', key: 'position', label: 'Ordre', min: 0 },
      { kind: 'boolean', key: 'published', label: 'Publiée' },
    ],
    schema: z.object({
      question: required('Question', 300),
      answer: required('Réponse', 5000),
      groups: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/)).max(20).catch([]),
      position,
      published: z.boolean().catch(true),
    }),
    defaults: { question: '', answer: '', groups: ['faq'], position: 0, published: true },
  },

  temoignages: {
    key: 'temoignages',
    label: 'Témoignages',
    singular: 'témoignage',
    description: 'Uniquement des avis authentiques : la publication exige une source, une date de vérification et l’accord du client.',
    permission: 'content:write',
    table: testimonials,
    orderBy: () => [asc(testimonials.position)],
    columns: [
      { label: 'Auteur', value: (r) => r.authorName },
      { label: 'Vérifié le', value: (r) => iso(r.verifiedAt), kind: 'date' },
      { label: 'Publié', value: (r) => (r.published ? 'published' : 'draft'), kind: 'status' },
    ],
    fields: async () => [
      { kind: 'text', key: 'authorName', label: 'Nom affiché (ex. « Karim B. »)' },
      { kind: 'text', key: 'company', label: 'Entreprise (facultatif)' },
      { kind: 'text', key: 'trade', label: 'Métier (facultatif)' },
      { kind: 'textarea', key: 'text', label: 'Témoignage (texte exact du client)', rows: 5 },
      { kind: 'textarea', key: 'sourceNote', label: 'Source et preuve (interne, non publiée)', rows: 2, help: 'Ex. e-mail du 12/03/2026 conservé dans le dossier client n°…' },
      { kind: 'datetime', key: 'verifiedAt', label: 'Date de vérification' },
      { kind: 'boolean', key: 'consentToPublish', label: 'Le client a donné son accord écrit pour la publication' },
      { kind: 'number', key: 'position', label: 'Ordre', min: 0 },
      { kind: 'boolean', key: 'published', label: 'Publié' },
    ],
    schema: z.object({
      authorName: required('Nom', 120),
      company: text(200),
      trade: text(120),
      text: required('Témoignage', 2000),
      sourceNote: text(1000),
      verifiedAt: isoDate,
      consentToPublish: z.boolean().catch(false),
      position,
      published: z.boolean().catch(false),
    }),
    defaults: { authorName: '', text: '', sourceNote: '', verifiedAt: '', consentToPublish: false, published: false, position: 0 },
    toEditor: (r) => ({ ...r, verifiedAt: iso(r.verifiedAt) }),
    check: (d) =>
      d.published && (!d.sourceNote || !d.verifiedAt || !d.consentToPublish)
        ? ['Publication refusée : renseignez la source, la date de vérification et l’accord du client.']
        : [],
  },

  redirections: {
    key: 'redirections',
    label: 'Redirections',
    singular: 'redirection',
    description: 'Redirige une ancienne adresse (introuvable) vers une nouvelle.',
    permission: 'redirects:write',
    table: redirects,
    orderBy: () => [asc(redirects.source)],
    columns: [
      { label: 'Ancienne adresse', value: (r) => r.source },
      { label: 'Destination', value: (r) => r.destination },
      { label: 'Type', value: (r) => (r.permanent ? '301 permanente' : '307 temporaire') },
      { label: 'Utilisations', value: (r) => String(r.hits) },
    ],
    fields: async () => [
      { kind: 'text', key: 'source', label: 'Ancienne adresse', help: 'Chemin commençant par /, sans domaine. Ex. /decennale-macon' },
      { kind: 'text', key: 'destination', label: 'Nouvelle adresse', help: 'Chemin interne (/metiers/macon) ou URL https complète.' },
      { kind: 'boolean', key: 'permanent', label: 'Redirection permanente (301)' },
    ],
    schema: z.object({
      source: z.string().trim().regex(/^\/[^\s?#]*$/, { error: 'Ancienne adresse : chemin commençant par /, sans paramètres.' }).max(500).transform((s) => (s.length > 1 ? s.replace(/\/$/, '') : s)),
      destination: z.string().trim().min(1, { error: 'Destination obligatoire.' }).max(1000).refine((v) => isSafeHref(v) && !v.startsWith('#'), { error: 'Destination invalide.' }),
      permanent: z.boolean().catch(true),
    }),
    defaults: { source: '/', destination: '/', permanent: true },
    check: (d) => (d.source === d.destination ? ['La destination doit être différente de l’adresse d’origine.'] : []),
  },
};

export function getEntity(key: string): EntityConfig | null {
  return Object.hasOwn(ENTITIES, key) ? ENTITIES[key]! : null;
}
