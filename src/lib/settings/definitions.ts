import { z } from 'zod';
import type { EditorField } from '@/lib/admin/editor-types';

const str = z.string().trim().max(2000).catch('');
const bool = (d: boolean) => z.boolean().catch(d);

export const settingsSchemas = {
  site: z.object({
    name: str,
    tagline: str,
    logo: str,
    showMascotLogo: bool(true),
    announcement: str,
    headerCtaLabel: str,
    headerCtaHref: str,
    callbackLabel: str,
    mobileBarQuoteLabel: str,
    footerText: str,
  }),
  contact: z.object({
    phone: str,
    email: str,
    address: str,
    openingHours: str,
    mapUrl: str,
  }),
  legal: z.object({
    companyName: str,
    legalForm: str,
    capital: str,
    siren: str,
    rcs: str,
    vatNumber: str,
    address: str,
    publicationDirector: str,
    orias: str,
    oriasCategory: str,
    brokerAuthorityText: str,
    professionalLiability: str,
    financialGuarantee: str,
    insurersDisclosure: str,
    capitalLinks: str,
    complaintsContact: str,
    complaintsDelays: str,
    mediatorName: str,
    mediatorUrl: str,
    mediatorAddress: str,
    hostName: str,
    hostAddress: str,
    hostContact: str,
    dpoContact: str,
  }),
  seo: z.object({
    defaultTitle: str,
    titleTemplate: str,
    defaultDescription: str,
    ogImage: str,
    allowIndexing: bool(false),
    organizationType: z.enum(['InsuranceAgency', 'Organization']).catch('InsuranceAgency'),
    areaServed: str,
  }),
  analytics: z.object({
    provider: z.enum(['none', 'ga4', 'plausible']).catch('none'),
    ga4Id: z.string().trim().regex(/^(G-[A-Z0-9]{4,20})?$/).catch(''),
    plausibleDomain: z.string().trim().regex(/^([a-z0-9.-]+)?$/i).catch(''),
    consentBannerText: str,
  }),
  quote: z.object({
    companyLookupEnabled: bool(true),
    notifyEmails: str,
    lookupNotice: str,
  }),
  privacy: z.object({
    leadRetentionMonths: z.coerce.number().int().min(1).max(120).catch(36),
    spamRetentionDays: z.coerce.number().int().min(1).max(365).catch(30),
    retentionNotice: str,
  }),
};

export type SettingsKey = keyof typeof settingsSchemas;
export type Settings = { [K in SettingsKey]: z.infer<(typeof settingsSchemas)[K]> };

export const SETTINGS_KEYS = Object.keys(settingsSchemas) as SettingsKey[];

export const SETTINGS_GROUPS: Record<SettingsKey, { label: string; description: string; fields: EditorField[] }> = {
  site: {
    label: 'Identité du site',
    description: 'Nom, logo, boutons d’en-tête et textes communs.',
    fields: [
      { kind: 'text', key: 'name', label: 'Nom du site / de la marque' },
      { kind: 'text', key: 'tagline', label: 'Signature courte' },
      { kind: 'image', key: 'logo', label: 'Logo (remplace la mascotte)' },
      { kind: 'boolean', key: 'showMascotLogo', label: 'Utiliser la mascotte comme logo si aucun logo' },
      { kind: 'text', key: 'announcement', label: 'Bandeau d’annonce (vide = masqué)' },
      { kind: 'text', key: 'headerCtaLabel', label: 'Bouton d’en-tête : texte' },
      { kind: 'url', key: 'headerCtaHref', label: 'Bouton d’en-tête : lien' },
      { kind: 'text', key: 'callbackLabel', label: 'Bouton « être rappelé » : texte (vide = masqué)' },
      { kind: 'text', key: 'mobileBarQuoteLabel', label: 'Barre mobile : texte du bouton devis' },
      { kind: 'textarea', key: 'footerText', label: 'Texte du pied de page', rows: 3, help: 'Variables : {{legal.companyName}}, {{legal.orias}}…' },
    ],
  },
  contact: {
    label: 'Coordonnées',
    description: 'Affichées dans le pied de page, la page Contact et les données structurées.',
    fields: [
      { kind: 'text', key: 'phone', label: 'Téléphone' },
      { kind: 'text', key: 'email', label: 'E-mail' },
      { kind: 'textarea', key: 'address', label: 'Adresse postale', rows: 2 },
      { kind: 'text', key: 'openingHours', label: 'Horaires' },
      { kind: 'url', key: 'mapUrl', label: 'Lien vers un plan (facultatif)' },
    ],
  },
  legal: {
    label: 'Mentions légales et réglementaires',
    description: 'À renseigner avec les informations officielles. Les champs vides apparaissent « à compléter » sur le site.',
    fields: [
      { kind: 'text', key: 'companyName', label: 'Dénomination sociale' },
      { kind: 'text', key: 'legalForm', label: 'Forme juridique' },
      { kind: 'text', key: 'capital', label: 'Capital social' },
      { kind: 'text', key: 'siren', label: 'SIREN' },
      { kind: 'text', key: 'rcs', label: 'Immatriculation RCS (ville et numéro)' },
      { kind: 'text', key: 'vatNumber', label: 'N° TVA intracommunautaire' },
      { kind: 'textarea', key: 'address', label: 'Adresse du siège', rows: 2 },
      { kind: 'text', key: 'publicationDirector', label: 'Directeur de la publication' },
      { kind: 'text', key: 'orias', label: 'Numéro ORIAS', help: 'Vérifiable sur orias.fr.' },
      { kind: 'text', key: 'oriasCategory', label: 'Catégorie ORIAS', help: 'Ex. « Courtier en assurance ».' },
      { kind: 'textarea', key: 'brokerAuthorityText', label: 'Autorité de contrôle', rows: 2 },
      { kind: 'textarea', key: 'professionalLiability', label: 'RC professionnelle du courtier (assureur, n° de contrat)', rows: 2 },
      { kind: 'textarea', key: 'financialGuarantee', label: 'Garantie financière (si applicable)', rows: 2 },
      { kind: 'textarea', key: 'insurersDisclosure', label: 'Information sur les assureurs avec lesquels le cabinet travaille', rows: 3, help: 'Mention exigée selon le mode d’exercice. Ne citez que des partenaires réels.' },
      { kind: 'textarea', key: 'capitalLinks', label: 'Liens capitalistiques (> 10 %) avec des assureurs', rows: 2 },
      { kind: 'textarea', key: 'complaintsContact', label: 'Service réclamations (adresse, e-mail)', rows: 2 },
      { kind: 'textarea', key: 'complaintsDelays', label: 'Délais de traitement des réclamations', rows: 2 },
      { kind: 'text', key: 'mediatorName', label: 'Médiateur compétent' },
      { kind: 'url', key: 'mediatorUrl', label: 'Site du médiateur' },
      { kind: 'textarea', key: 'mediatorAddress', label: 'Adresse du médiateur', rows: 2 },
      { kind: 'text', key: 'hostName', label: 'Hébergeur : nom' },
      { kind: 'textarea', key: 'hostAddress', label: 'Hébergeur : adresse', rows: 2 },
      { kind: 'text', key: 'hostContact', label: 'Hébergeur : contact' },
      { kind: 'text', key: 'dpoContact', label: 'Contact données personnelles / DPO' },
    ],
  },
  seo: {
    label: 'Référencement',
    description: 'Valeurs par défaut des balises et indexation.',
    fields: [
      { kind: 'boolean', key: 'allowIndexing', label: 'Autoriser l’indexation par les moteurs de recherche', help: 'À activer seulement quand les mentions légales sont complètes.' },
      { kind: 'text', key: 'defaultTitle', label: 'Titre par défaut' },
      { kind: 'text', key: 'titleTemplate', label: 'Modèle de titre', help: '%s est remplacé par le titre de la page.' },
      { kind: 'textarea', key: 'defaultDescription', label: 'Description par défaut', rows: 2 },
      { kind: 'image', key: 'ogImage', label: 'Image de partage par défaut (1200×630)' },
      { kind: 'select', key: 'organizationType', label: 'Type Schema.org', options: [
        { value: 'InsuranceAgency', label: 'InsuranceAgency (courtier / agence)' },
        { value: 'Organization', label: 'Organization' },
      ] },
      { kind: 'text', key: 'areaServed', label: 'Zone desservie', help: 'Ex. « France ».' },
    ],
  },
  analytics: {
    label: 'Mesure d’audience et cookies',
    description: 'L’outil n’est chargé qu’après consentement du visiteur.',
    fields: [
      { kind: 'select', key: 'provider', label: 'Outil', options: [
        { value: 'none', label: 'Aucun' },
        { value: 'ga4', label: 'Google Analytics 4' },
        { value: 'plausible', label: 'Plausible' },
      ] },
      { kind: 'text', key: 'ga4Id', label: 'Identifiant GA4 (G-XXXXXXX)' },
      { kind: 'text', key: 'plausibleDomain', label: 'Domaine Plausible' },
      { kind: 'textarea', key: 'consentBannerText', label: 'Texte du bandeau cookies', rows: 3 },
    ],
  },
  quote: {
    label: 'Demandes de devis',
    description: 'Recherche d’entreprise et notifications.',
    fields: [
      { kind: 'boolean', key: 'companyLookupEnabled', label: 'Recherche automatique par SIREN (annuaire public des entreprises)' },
      { kind: 'textarea', key: 'lookupNotice', label: 'Mention affichée sous le champ SIREN', rows: 2 },
      { kind: 'text', key: 'notifyEmails', label: 'E-mails notifiés à chaque demande (séparés par des virgules)', help: 'Nécessite RESEND_API_KEY.' },
    ],
  },
  privacy: {
    label: 'Données personnelles (RGPD)',
    description: 'Durées de conservation appliquées par la purge automatique.',
    fields: [
      { kind: 'number', key: 'leadRetentionMonths', label: 'Conservation des prospects sans suite (mois après le dernier échange)', min: 1, max: 120 },
      { kind: 'number', key: 'spamRetentionDays', label: 'Conservation des demandes classées « spam » (jours)', min: 1, max: 365 },
      { kind: 'textarea', key: 'retentionNotice', label: 'Mention d’information affichée sous les formulaires', rows: 3 },
    ],
  },
};

export function parseSettings<K extends SettingsKey>(key: K, value: unknown): Settings[K] {
  return settingsSchemas[key].parse(value ?? {}) as Settings[K];
}
