import type { EditorField } from '@/lib/admin/editor-types';
import type { BlockType } from './types';

interface BlockDefinition {
  label: string;
  description: string;
  fields: EditorField[];
  defaults: Record<string, unknown>;
}

const cta = (prefix: string, label: string): EditorField[] => [
  { kind: 'text', key: `${prefix}Label`, label: `${label} : texte du bouton` },
  { kind: 'url', key: `${prefix}Href`, label: `${label} : lien`, placeholder: '/devis' },
];

const items = (itemLabel: string, extra: EditorField[] = []): EditorField => ({
  kind: 'list',
  key: 'items',
  label: 'Éléments',
  itemLabel,
  titleKey: 'title',
  fields: [{ kind: 'text', key: 'title', label: 'Titre' }, { kind: 'textarea', key: 'text', label: 'Texte', rows: 2 }, ...extra],
});

const heading: EditorField[] = [
  { kind: 'text', key: 'title', label: 'Titre de la section' },
  { kind: 'textarea', key: 'intro', label: 'Introduction', rows: 2 },
];

export const BLOCKS: Record<BlockType, BlockDefinition> = {
  hero: {
    label: 'Bandeau principal',
    description: 'Titre de page, accroche, points forts et formulaire de devis ou boutons.',
    fields: [
      { kind: 'text', key: 'eyebrow', label: 'Surtitre (facultatif)' },
      { kind: 'text', key: 'title', label: 'Titre principal (H1)' },
      { kind: 'textarea', key: 'subtitle', label: 'Accroche', rows: 2, help: 'Mettez un passage entre **astérisques doubles** pour le surligner.' },
      { kind: 'strings', key: 'bullets', label: 'Points forts (un par ligne)' },
      { kind: 'boolean', key: 'showQuoteForm', label: 'Afficher le formulaire de devis dans le bandeau' },
      { kind: 'text', key: 'formKey', label: 'Formulaire affiché', help: 'Clé du formulaire, par défaut « devis ».' },
      ...cta('primary', 'Bouton principal'),
      ...cta('secondary', 'Bouton secondaire'),
      { kind: 'image', key: 'image', label: 'Illustration (remplace la mascotte)' },
      { kind: 'text', key: 'imageAlt', label: 'Texte alternatif de l’illustration' },
      { kind: 'boolean', key: 'showMascot', label: 'Afficher la mascotte M. Décennale' },
      { kind: 'text', key: 'bubbleTitle', label: 'Bulle de la mascotte : titre' },
      { kind: 'text', key: 'bubbleText', label: 'Bulle de la mascotte : texte' },
    ],
    defaults: { title: 'Titre', subtitle: '', bullets: [], showQuoteForm: false, formKey: 'devis', showMascot: false },
  },
  highlights: {
    label: 'Chiffres et engagements',
    description: 'Bandeau de 2 à 4 engagements courts.',
    fields: [items('Engagement')],
    defaults: { items: [] },
  },
  trades_grid: {
    label: 'Grille des métiers',
    description: 'Liste des métiers publiés (administrables dans « Métiers »).',
    fields: [
      ...heading,
      { kind: 'select', key: 'linkTo', label: 'Un clic sur un métier ouvre', options: [
        { value: 'page', label: 'La page du métier' },
        { value: 'quote', label: 'Le formulaire de devis pré-rempli' },
      ] },
      { kind: 'boolean', key: 'onlyHome', label: 'Uniquement les métiers « mis en avant »' },
      { kind: 'boolean', key: 'showOther', label: 'Ajouter un bouton « Autre métier »' },
    ],
    defaults: { title: 'Votre métier', intro: '', linkTo: 'page', onlyHome: true, showOther: true },
  },
  features: {
    label: 'Avantages / raisons',
    description: 'Cartes titre + texte sur deux colonnes.',
    fields: [...heading, items('Carte')],
    defaults: { title: '', intro: '', items: [] },
  },
  steps: {
    label: 'Étapes du parcours',
    description: 'Parcours numéroté (ex. demande → rappel → attestation).',
    fields: [...heading, items('Étape')],
    defaults: { title: '', intro: '', items: [] },
  },
  checklist: {
    label: 'Liste à cocher',
    description: 'Liste de points (ex. pièces à préparer).',
    fields: [
      { kind: 'text', key: 'title', label: 'Titre' },
      { kind: 'strings', key: 'items', label: 'Éléments (un par ligne)' },
      { kind: 'textarea', key: 'note', label: 'Note sous la liste', rows: 2 },
    ],
    defaults: { title: '', items: [], note: '' },
  },
  faq: {
    label: 'Questions fréquentes',
    description: 'Questions de la rubrique FAQ, filtrées par groupe.',
    fields: [
      ...heading,
      { kind: 'text', key: 'group', label: 'Groupe de questions', help: 'Ex. « accueil », « decennale ». Vide = toutes les questions.' },
      { kind: 'number', key: 'limit', label: 'Nombre maximum (0 = toutes)', min: 0 },
    ],
    defaults: { title: 'Questions fréquentes', intro: '', group: '', limit: 0 },
  },
  cta: {
    label: 'Appel à l’action',
    description: 'Encadré coloré avec bouton.',
    fields: [
      { kind: 'text', key: 'title', label: 'Titre' },
      { kind: 'textarea', key: 'text', label: 'Texte', rows: 2 },
      ...cta('button', 'Bouton'),
      { kind: 'boolean', key: 'showMascot', label: 'Afficher la mascotte' },
    ],
    defaults: { title: '', text: '', buttonLabel: 'Demander un devis', buttonHref: '/devis', showMascot: true },
  },
  rich_text: {
    label: 'Texte libre',
    description: 'Contenu rédactionnel en Markdown.',
    fields: [
      { kind: 'text', key: 'title', label: 'Titre (facultatif)' },
      { kind: 'markdown', key: 'body', label: 'Contenu', rows: 14, help: 'Markdown. Variables possibles : {{legal.companyName}}, {{contact.email}}…' },
      { kind: 'boolean', key: 'narrow', label: 'Colonne de lecture étroite' },
    ],
    defaults: { title: '', body: '', narrow: true },
  },
  image_text: {
    label: 'Image et texte',
    description: 'Image à côté d’un texte.',
    fields: [
      { kind: 'text', key: 'title', label: 'Titre' },
      { kind: 'markdown', key: 'body', label: 'Texte', rows: 6 },
      { kind: 'image', key: 'image', label: 'Image' },
      { kind: 'text', key: 'imageAlt', label: 'Texte alternatif' },
      { kind: 'select', key: 'imagePosition', label: 'Position de l’image', options: [
        { value: 'right', label: 'À droite' },
        { value: 'left', label: 'À gauche' },
      ] },
      ...cta('button', 'Bouton (facultatif)'),
    ],
    defaults: { title: '', body: '', image: '', imageAlt: '', imagePosition: 'right' },
  },
  products_grid: {
    label: 'Nos assurances',
    description: 'Cartes des offres publiées.',
    fields: heading,
    defaults: { title: 'Nos assurances', intro: '' },
  },
  testimonials: {
    label: 'Témoignages',
    description: 'Témoignages vérifiés et publiés uniquement. Le bloc est masqué s’il n’y en a aucun.',
    fields: heading,
    defaults: { title: 'Ils nous ont fait confiance', intro: '' },
  },
  articles_list: {
    label: 'Derniers guides',
    description: 'Derniers articles publiés.',
    fields: [...heading, { kind: 'number', key: 'limit', label: 'Nombre d’articles', min: 1, max: 12 }],
    defaults: { title: 'Nos guides', intro: '', limit: 3 },
  },
  quote_form: {
    label: 'Formulaire',
    description: 'Formulaire en étapes (devis, rappel ou contact).',
    fields: [...heading, { kind: 'text', key: 'formKey', label: 'Clé du formulaire', help: '« devis », « rappel » ou « contact ».' }],
    defaults: { title: '', intro: '', formKey: 'devis' },
  },
  contact_info: {
    label: 'Coordonnées',
    description: 'Coordonnées issues des paramètres « Contact ».',
    fields: [{ kind: 'text', key: 'title', label: 'Titre' }],
    defaults: { title: 'Nos coordonnées' },
  },
  legal_info: {
    label: 'Informations légales',
    description: 'Tableau des informations légales et réglementaires (paramètres « Légal »).',
    fields: [
      { kind: 'text', key: 'title', label: 'Titre' },
      { kind: 'select', key: 'set', label: 'Informations affichées', options: [
        { value: 'identity', label: 'Identité de l’entreprise et publication' },
        { value: 'broker', label: 'Statut de courtier (ORIAS, ACPR, garanties)' },
        { value: 'complaints', label: 'Réclamations et médiation' },
        { value: 'host', label: 'Hébergeur' },
      ] },
    ],
    defaults: { title: '', set: 'identity' },
  },
};

export function newSection(type: BlockType) {
  return {
    id: Math.random().toString(36).slice(2, 10),
    type,
    data: structuredClone(BLOCKS[type].defaults),
  };
}
