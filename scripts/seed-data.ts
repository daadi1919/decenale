/**
 * Contenus initiaux. Ils reprennent les textes de la maquette « M. Décennale v11 »
 * et des informations générales vérifiables (Code civil, Code des assurances).
 * Aucun partenaire, numéro ORIAS, tarif, critère d'acceptation ou témoignage n'est inventé :
 * les champs correspondants restent vides et apparaissent « à compléter ».
 * Les engagements commerciaux repris de la maquette (ex. « attestation sous 2 heures »)
 * sont à valider par le cabinet avant mise en ligne (voir README).
 */
import type { Section } from '../src/lib/blocks/types';
import type { FormStep } from '../src/lib/forms/types';
import type { NavItem } from '../src/lib/content/nav-types';

let n = 0;
const s = (type: Section['type'], data: Record<string, unknown>): Section => ({ id: `s${++n}`, type, data });

/* ─────────────── Paramètres ─────────────── */

export const settingsSeed: Record<string, Record<string, unknown>> = {
  site: {
    name: 'M. Décennale',
    tagline: 'Courtier en décennale et RC Pro pour le BTP',
    logo: '',
    showMascotLogo: true,
    announcement: '',
    headerCtaLabel: 'Mon devis',
    headerCtaHref: '/devis',
    callbackLabel: 'Être rappelé',
    mobileBarQuoteLabel: 'Mon devis',
    footerText:
      '{{site.name}}, courtier en assurance. {{legal.companyName}}, immatriculé à l’ORIAS sous le n° {{legal.orias}} (orias.fr).',
  },
  contact: { phone: '', email: '', address: '', openingHours: '', mapUrl: '' },
  legal: {
    brokerAuthorityText:
      'Autorité de contrôle prudentiel et de résolution (ACPR), 4 place de Budapest, CS 92459, 75436 Paris Cedex 09.',
    complaintsDelays:
      'Accusé de réception sous 10 jours ouvrables maximum, sauf réponse apportée dans ce délai ; réponse sous 2 mois maximum à compter de la réception de la réclamation (recommandation ACPR 2022-R-01).',
  },
  seo: {
    defaultTitle: 'M. Décennale : assurance décennale et RC Pro pour le BTP',
    titleTemplate: '%s | M. Décennale',
    defaultDescription:
      'Courtier en assurance décennale et responsabilité civile professionnelle pour les artisans et entreprises du bâtiment. Demande de devis en ligne, étude par un conseiller.',
    ogImage: '',
    allowIndexing: false,
    organizationType: 'InsuranceAgency',
    areaServed: 'France',
  },
  analytics: {
    provider: 'none',
    ga4Id: '',
    plausibleDomain: '',
    consentBannerText:
      'Nous utilisons des cookies nécessaires au fonctionnement du site. Avec votre accord, nous mesurons aussi l’audience pour améliorer nos pages. Vous pouvez changer d’avis à tout moment depuis le lien « Cookies » en bas de page.',
  },
  quote: {
    companyLookupEnabled: true,
    notifyEmails: '',
    lookupNotice:
      'Seul votre numéro est transmis à l’annuaire public des entreprises (recherche-entreprises.api.gouv.fr) pour pré-remplir le formulaire.',
  },
  privacy: {
    leadRetentionMonths: 36,
    spamRetentionDays: 30,
    retentionNotice:
      'Vos informations servent uniquement à étudier votre demande et à vous recontacter. Sans contrat conclu, elles sont conservées {{privacy.leadRetentionMonths}} mois après notre dernier échange. Vos droits : voir la [politique de confidentialité](/confidentialite).',
  },
};

/* ─────────────── Navigation ─────────────── */

export const menusSeed: Record<string, NavItem[]> = {
  header: [
    { label: 'Décennale', href: '/assurance/decennale' },
    { label: 'RC Pro', href: '/assurance/rc-pro' },
    { label: 'Métiers', href: '/metiers' },
    { label: 'Guides', href: '/guides' },
    { label: 'FAQ', href: '/faq' },
    { label: 'Contact', href: '/contact' },
  ],
  footer: [
    {
      label: 'Assurances',
      href: '',
      children: [
        { label: 'Assurance décennale', href: '/assurance/decennale' },
        { label: 'RC professionnelle', href: '/assurance/rc-pro' },
        { label: 'Assurance par métier', href: '/metiers' },
        { label: 'Demande de devis', href: '/devis' },
      ],
    },
    {
      label: 'Le cabinet',
      href: '',
      children: [
        { label: 'À propos', href: '/a-propos' },
        { label: 'Contact', href: '/contact' },
        { label: 'Questions fréquentes', href: '/faq' },
        { label: 'Guides', href: '/guides' },
      ],
    },
    {
      label: 'Informations',
      href: '',
      children: [
        { label: 'Mentions légales', href: '/mentions-legales' },
        { label: 'Informations réglementaires', href: '/informations-reglementaires' },
        { label: 'Réclamations', href: '/reclamations' },
        { label: 'Confidentialité', href: '/confidentialite' },
        { label: 'Cookies', href: '/cookies' },
      ],
    },
  ],
};

/* ─────────────── Formulaires ─────────────── */

const consentQuote = 'J’accepte d’être recontacté au sujet de ma demande de devis.';

export const formsSeed: {
  key: string;
  name: string;
  type: 'quote' | 'callback' | 'contact';
  steps: FormStep[];
  submitLabel: string;
  successTitle: string;
  successMessage: string;
  consentText: string;
}[] = [
  {
    key: 'devis',
    name: 'Demande de devis',
    type: 'quote',
    submitLabel: 'Demander mon devis',
    successTitle: 'Merci, votre demande est enregistrée !',
    successMessage:
      'Un conseiller étudie votre dossier et vous rappelle. Aucun tarif ni aucune garantie ne vous est proposé sans cette étude.',
    consentText: '{{privacy.retentionNotice}}',
    steps: [
      {
        id: 'entreprise',
        title: 'Entreprise',
        legend: 'Votre devis',
        intro: 'Tapez votre numéro, le reste se remplit.',
        fields: [
          { key: 'siren', label: 'SIREN ou SIRET', type: 'siren', allowNone: true, mapTo: 'siren', placeholder: '123 456 789' },
          { key: 'companyName', label: 'Dénomination sociale', type: 'text', required: true, mapTo: 'companyName', autofill: 'companyName' },
          {
            key: 'legalForm',
            label: 'Forme juridique',
            type: 'select',
            autofill: 'legalForm',
            options: ['Entrepreneur individuel', 'Micro-entreprise', 'EURL', 'SARL', 'SAS', 'SASU', 'Autre'],
          },
          { key: 'address', label: 'Adresse', type: 'text', autofill: 'address' },
          { key: 'postalCode', label: 'Code postal', type: 'postal_code', required: true, width: 'half', mapTo: 'postalCode', autofill: 'postalCode' },
          { key: 'city', label: 'Ville', type: 'text', width: 'half', autofill: 'city' },
          { key: 'creationDate', label: 'Date de création', type: 'date', autofill: 'creationDate' },
          { key: 'primaryTrade', label: 'Votre métier principal', type: 'trade', required: true, mapTo: 'primaryTrade', autofill: 'trade' },
        ],
      },
      {
        id: 'contact',
        title: 'Contact',
        legend: 'Où vous envoyer le devis ?',
        fields: [
          { key: 'firstName', label: 'Prénom', type: 'text', required: true, width: 'half', mapTo: 'firstName', autofill: 'directorFirstName' },
          { key: 'lastName', label: 'Nom', type: 'text', required: true, width: 'half', mapTo: 'lastName', autofill: 'directorLastName' },
          { key: 'phone', label: 'Téléphone', type: 'tel', required: true, mapTo: 'phone' },
          { key: 'email', label: 'E-mail', type: 'email', required: true, mapTo: 'email' },
          { key: 'consent', label: consentQuote, type: 'consent' },
        ],
      },
      {
        id: 'precisions',
        title: 'Précisions',
        legend: 'Demande enregistrée',
        intro: 'Un conseiller vous rappellera. Ces précisions, facultatives, permettent d’aller plus vite.',
        fields: [
          { key: 'productInterest', label: 'Contrat recherché', type: 'radio', mapTo: 'productInterest', options: ['Décennale et RC Pro', 'Décennale', 'RC Pro'] },
          { key: 'secondaryTrades', label: 'Activités secondaires', type: 'trades', help: 'Toutes les activités exercées doivent être déclarées.' },
          { key: 'turnover', label: 'Chiffre d’affaires annuel HT', type: 'money', width: 'half' },
          { key: 'headcount', label: 'Effectif, vous compris', type: 'number', width: 'half', min: 1 },
          { key: 'currentInsurance', label: 'Êtes-vous actuellement assuré ?', type: 'radio', options: ['Oui', 'Non', 'Résilié'] },
          { key: 'claims5y', label: 'Un sinistre déclaré sur les 5 dernières années ?', type: 'radio', options: ['Non', 'Oui'] },
          { key: 'effectiveDate', label: 'Date d’effet souhaitée', type: 'date' },
          { key: 'comments', label: 'Informations complémentaires', type: 'textarea', placeholder: 'Ex. motif d’une résiliation, chantier à venir…' },
        ],
      },
    ],
  },
  {
    key: 'rappel',
    name: 'Demande de rappel',
    type: 'callback',
    submitLabel: 'Demander un rappel',
    successTitle: 'C’est noté !',
    successMessage: 'Un conseiller vous rappelle au numéro indiqué.',
    consentText: '{{privacy.retentionNotice}}',
    steps: [
      {
        id: 'rappel',
        title: 'Rappel',
        legend: 'Être rappelé',
        fields: [
          { key: 'firstName', label: 'Prénom', type: 'text', required: true, width: 'half', mapTo: 'firstName' },
          { key: 'lastName', label: 'Nom', type: 'text', required: true, width: 'half', mapTo: 'lastName' },
          { key: 'phone', label: 'Téléphone', type: 'tel', required: true, mapTo: 'phone' },
          { key: 'slot', label: 'Moment préféré', type: 'radio', options: ['Dès que possible', 'Matin', 'Après-midi'] },
          { key: 'consent', label: 'J’accepte d’être rappelé au sujet de ma demande.', type: 'consent' },
        ],
      },
    ],
  },
  {
    key: 'contact',
    name: 'Contact',
    type: 'contact',
    submitLabel: 'Envoyer mon message',
    successTitle: 'Message envoyé',
    successMessage: 'Merci, nous vous répondons dans les meilleurs délais.',
    consentText: '{{privacy.retentionNotice}}',
    steps: [
      {
        id: 'message',
        title: 'Message',
        legend: 'Écrivez-nous',
        fields: [
          { key: 'firstName', label: 'Prénom', type: 'text', required: true, width: 'half', mapTo: 'firstName' },
          { key: 'lastName', label: 'Nom', type: 'text', required: true, width: 'half', mapTo: 'lastName' },
          { key: 'email', label: 'E-mail', type: 'email', required: true, width: 'half', mapTo: 'email' },
          { key: 'phone', label: 'Téléphone', type: 'tel', width: 'half', mapTo: 'phone' },
          { key: 'companyName', label: 'Entreprise', type: 'text', mapTo: 'companyName' },
          { key: 'message', label: 'Votre message', type: 'textarea', required: true },
          { key: 'consent', label: 'J’accepte que mes informations soient utilisées pour répondre à mon message.', type: 'consent' },
        ],
      },
    ],
  },
];

/* ─────────────── Pages ─────────────── */

const legalNote =
  '> Les informations signalées « [à compléter] » doivent être renseignées dans *Administration → Paramètres → Mentions légales et réglementaires*.';

export const pagesSeed: {
  slug: string;
  title: string;
  system?: boolean;
  seoTitle?: string;
  seoDescription?: string;
  sections: Section[];
}[] = [
  {
    slug: '',
    title: 'Accueil',
    system: true,
    seoTitle: 'Assurance décennale et RC Pro pour les artisans du BTP',
    seoDescription:
      'Courtier spécialisé en assurance décennale et RC Pro pour les professionnels du bâtiment, y compris les dossiers compliqués. Demandez votre devis en ligne.',
    sections: [
      s('hero', {
        title: 'Le courtier qui assure même les cas compliqués.',
        subtitle: 'Décennale et RC Pro, sans prise de tête. **Attestation sous 2 heures** si votre dossier est conforme.',
        bullets: [],
        showQuoteForm: true,
        formKey: 'devis',
        showMascot: true,
        bubbleTitle: 'Bonjour, moi c’est M. Décennale.',
        bubbleText: 'Donnez-moi votre SIREN, je remplis le reste.',
      }),
      s('highlights', {
        items: [
          { title: 'Sous 2 heures', text: 'Votre attestation, dossier conforme' },
          { title: 'Cas compliqués', text: 'Résiliation, sinistre, création : on regarde' },
          { title: 'À garanties égales', text: 'On compare avec votre contrat actuel' },
          { title: 'Un vrai conseiller', text: 'Il vous rappelle et suit votre dossier' },
        ],
      }),
      s('trades_grid', {
        title: 'Vous faites quoi sur le chantier ?',
        intro: 'Touchez votre métier, on s’occupe de la suite.',
        linkTo: 'quote',
        onlyHome: true,
        showOther: true,
      }),
      s('products_grid', {
        title: 'Deux assurances pour travailler sereinement',
        intro: 'La décennale protège vos ouvrages après réception, la RC Pro couvre les dommages causés pendant votre activité.',
      }),
      s('features', {
        title: 'Pourquoi ça vous simplifie la vie',
        items: [
          { title: 'La décennale, notre spécialité', text: 'Vous parlez à quelqu’un qui connaît les métiers du bâtiment.' },
          { title: 'Vos garanties, comparées ligne à ligne', text: 'Nous partons de votre contrat actuel, pour comparer ce qui est comparable.' },
          { title: 'Un dossier compliqué reste un dossier', text: 'Résiliation, sinistre, reprise du passé : nous cherchons une solution.' },
          { title: 'Attestation sous 2 heures', text: 'Dès que votre dossier est conforme, pour démarrer votre chantier.' },
        ],
      }),
      s('steps', {
        title: 'De la demande à l’attestation',
        items: [
          { title: 'Vous faites votre demande', text: 'Votre SIREN, votre métier, votre téléphone.' },
          { title: 'Un conseiller vous rappelle', text: 'Il vérifie votre dossier avec vous et vous présente la proposition.' },
          { title: 'Vous recevez votre attestation', text: 'Sous 2 heures une fois le dossier conforme.' },
        ],
      }),
      s('checklist', {
        title: 'Préparez ces pièces pour aller vite',
        items: [
          'Extrait Kbis ou avis de situation',
          'Pièce d’identité du dirigeant',
          'Justificatifs d’expérience ou diplôme',
          'Attestation actuelle, si vous êtes assuré',
          'Relevé de sinistralité',
        ],
        note: 'Liste indicative : votre conseiller vous confirme les pièces nécessaires à votre dossier.',
      }),
      s('testimonials', { title: 'Ils nous ont fait confiance', intro: '' }),
      s('faq', { title: 'Vous vous demandez sûrement', group: 'accueil', limit: 0 }),
      s('cta', {
        title: 'Un chantier qui démarre ?',
        text: 'On s’en occupe ensemble, même si votre dossier est compliqué.',
        buttonLabel: 'Faire mon devis',
        buttonHref: '/devis',
        showMascot: true,
      }),
    ],
  },
  {
    slug: 'devis',
    title: 'Demande de devis',
    system: true,
    seoTitle: 'Demande de devis décennale et RC Pro',
    seoDescription:
      'Demandez votre devis d’assurance décennale ou RC Pro : quelques minutes en ligne, puis un conseiller étudie votre dossier et vous rappelle.',
    sections: [
      s('quote_form', {
        title: 'Votre demande de devis',
        intro: 'Quelques minutes suffisent. Un conseiller étudie ensuite votre dossier et vous rappelle : aucun tarif n’est annoncé sans cette étude.',
        formKey: 'devis',
      }),
      s('steps', {
        title: 'Et ensuite ?',
        items: [
          { title: 'Nous étudions votre dossier', text: 'Activités, expérience, historique d’assurance.' },
          { title: 'Un conseiller vous rappelle', text: 'Il vérifie les informations avec vous et vous indique les pièces utiles.' },
          { title: 'Vous recevez une proposition', text: 'Garanties et conditions de l’assureur, à comparer avant de vous engager.' },
        ],
      }),
      s('faq', { title: 'Questions sur le devis', group: 'devis', limit: 0 }),
    ],
  },
  {
    slug: 'metiers',
    title: 'Assurance par métier',
    system: true,
    seoTitle: 'Assurance décennale et RC Pro par métier du bâtiment',
    seoDescription: 'Maçon, couvreur, plombier, électricien, peintre… Trouvez les informations d’assurance propres à votre métier du BTP.',
    sections: [
      s('hero', {
        eyebrow: 'Assurance par métier',
        title: 'Une assurance qui correspond à ce que vous faites vraiment',
        subtitle: 'Les activités déclarées figurent sur votre attestation : elles doivent correspondre à vos chantiers.',
        primaryLabel: 'Demander un devis',
        primaryHref: '/devis',
      }),
      s('trades_grid', { title: 'Choisissez votre métier', linkTo: 'page', onlyHome: false, showOther: false }),
      s('cta', {
        title: 'Votre métier n’est pas dans la liste ?',
        text: 'Décrivez votre activité dans la demande de devis : un conseiller étudie votre situation.',
        buttonLabel: 'Faire ma demande',
        buttonHref: '/devis',
        showMascot: false,
      }),
    ],
  },
  {
    slug: 'guides',
    title: 'Guides',
    system: true,
    seoTitle: 'Guides de l’assurance construction',
    seoDescription: 'Décennale, RC Pro, attestation d’assurance : nos guides pour les professionnels du bâtiment.',
    sections: [
      s('hero', { eyebrow: 'Guides', title: 'Comprendre vos assurances de professionnel du bâtiment', subtitle: '' }),
      s('articles_list', { title: '', limit: 50 }),
    ],
  },
  {
    slug: 'faq',
    title: 'Questions fréquentes',
    system: true,
    seoDescription: 'Réponses aux questions fréquentes sur l’assurance décennale, la RC Pro et notre rôle de courtier.',
    sections: [
      s('hero', { eyebrow: 'FAQ', title: 'Questions fréquentes', subtitle: 'Vous ne trouvez pas votre réponse ? Un conseiller vous rappelle.', primaryLabel: 'Être rappelé', primaryHref: '/contact' }),
      s('faq', { title: '', group: 'faq', limit: 0 }),
    ],
  },
  {
    slug: 'a-propos',
    title: 'À propos',
    system: true,
    seoDescription: 'M. Décennale, courtier en assurance spécialisé dans les professionnels du bâtiment.',
    sections: [
      s('hero', { eyebrow: 'À propos', title: 'Un courtier qui parle chantier', subtitle: 'Décennale et RC Pro pour les artisans et entreprises du bâtiment.' }),
      s('rich_text', {
        title: 'Notre rôle de courtier',
        narrow: true,
        body: [
          'Nous ne sommes pas un assureur : en tant que courtier, nous recherchons pour vous un contrat adapté à vos activités auprès des assureurs avec lesquels nous travaillons, puis nous vous accompagnons pendant toute la vie du contrat.',
          '',
          'Concrètement, nous :',
          '',
          '- recueillons vos besoins et vérifions les activités à déclarer ;',
          '- présentons votre dossier aux assureurs ;',
          '- vous expliquons les garanties, exclusions et franchises de la proposition ;',
          '- vous aidons lors d’un changement d’activité ou d’un sinistre.',
          '',
          '*Présentation du cabinet à compléter par l’équipe (histoire, équipe, implantation).*',
        ].join('\n'),
      }),
      s('legal_info', { title: 'Notre statut', set: 'broker' }),
      s('cta', { title: 'Parlons de votre activité', text: 'Un conseiller vous rappelle pour faire le point.', buttonLabel: 'Demander un devis', buttonHref: '/devis', showMascot: true }),
    ],
  },
  {
    slug: 'contact',
    title: 'Contact',
    system: true,
    seoDescription: 'Contactez M. Décennale, courtier en assurance décennale et RC Pro pour le BTP.',
    sections: [
      s('hero', { eyebrow: 'Contact', title: 'Une question ? Écrivez-nous', subtitle: 'Pour un devis, le plus rapide reste la demande en ligne.', primaryLabel: 'Demander un devis', primaryHref: '/devis' }),
      s('contact_info', { title: 'Nos coordonnées' }),
      s('quote_form', { title: '', intro: '', formKey: 'contact' }),
    ],
  },
  {
    slug: 'mentions-legales',
    title: 'Mentions légales',
    system: true,
    sections: [
      s('legal_info', { title: 'Éditeur du site', set: 'identity' }),
      s('legal_info', { title: 'Statut d’intermédiaire en assurance', set: 'broker' }),
      s('legal_info', { title: 'Hébergement', set: 'host' }),
      s('rich_text', {
        title: 'Propriété intellectuelle',
        narrow: true,
        body:
          'L’ensemble des contenus de ce site (textes, illustrations, logo) est la propriété de {{legal.companyName}}, sauf mention contraire. Toute reproduction sans autorisation est interdite.\n\n' +
          legalNote,
      }),
    ],
  },
  {
    slug: 'informations-reglementaires',
    title: 'Informations réglementaires',
    system: true,
    sections: [
      s('legal_info', { title: 'Notre statut', set: 'broker' }),
      s('rich_text', {
        title: 'Notre devoir de conseil',
        narrow: true,
        body:
          'Avant toute souscription, nous recueillons vos exigences et vos besoins afin de vous proposer un contrat cohérent avec ceux-ci, et nous vous remettons une information claire sur les garanties proposées (articles L521-1 et suivants du Code des assurances).\n\n' +
          legalNote,
      }),
    ],
  },
  {
    slug: 'reclamations',
    title: 'Réclamations et médiation',
    system: true,
    sections: [
      s('rich_text', {
        title: 'Comment nous adresser une réclamation',
        narrow: true,
        body: 'Une réclamation est l’expression d’un mécontentement envers notre cabinet. Elle peut être adressée gratuitement au service ci-dessous.',
      }),
      s('legal_info', { title: '', set: 'complaints' }),
    ],
  },
  {
    slug: 'confidentialite',
    title: 'Politique de confidentialité',
    system: true,
    sections: [
      s('rich_text', {
        title: '',
        narrow: true,
        body: `## Responsable du traitement

{{legal.companyName}}, {{legal.address}}. Contact données personnelles : {{legal.dpoContact}}.

## Données collectées et finalités

Lorsque vous remplissez un formulaire (devis, rappel, contact), nous collectons les informations que vous saisissez : identité et coordonnées, informations sur votre entreprise et votre activité, situation d’assurance. Elles servent à étudier votre demande, à vous recontacter et, le cas échéant, à rechercher un contrat auprès d’assureurs.

**Base légale :** mesures précontractuelles prises à votre demande et votre consentement à être recontacté.

Si vous saisissez un numéro SIREN, seul ce numéro est transmis à l’annuaire public des entreprises (recherche-entreprises.api.gouv.fr) pour pré-remplir le formulaire.

## Destinataires

Les membres habilités de notre cabinet et, avec votre accord dans le cadre de l’étude de votre dossier, les assureurs ou intermédiaires sollicités. Nos prestataires techniques (hébergement, envoi d’e-mails) agissent sur nos instructions.

## Durées de conservation

- Demandes sans suite : {{privacy.leadRetentionMonths}} mois après notre dernier échange, puis anonymisation automatique.
- Demandes identifiées comme indésirables : {{privacy.spamRetentionDays}} jours.
- Dossiers ayant abouti à un contrat : durée de la relation contractuelle et délais de prescription applicables.

Nous ne conservons pas votre adresse IP : seule une empreinte non réversible est utilisée pour limiter les abus.

## Vos droits

Vous disposez d’un droit d’accès, de rectification, d’effacement, de limitation, d’opposition et de portabilité. Pour les exercer : {{legal.dpoContact}}. Vous pouvez introduire une réclamation auprès de la CNIL (cnil.fr).

## Cookies

Voir notre page [cookies](/cookies).`,
      }),
    ],
  },
  {
    slug: 'cookies',
    title: 'Gestion des cookies',
    system: true,
    sections: [
      s('rich_text', {
        title: '',
        narrow: true,
        body: `## Cookies nécessaires

Ils ne requièrent pas votre consentement :

- **md_consent** : mémorise votre choix concernant les cookies (6 mois) ;
- **md_session** : uniquement pour les membres de l’équipe connectés à l’administration.

## Mesure d’audience

Si un outil de mesure d’audience est activé, il n’est chargé qu’après votre accord, donné via le bandeau cookies. Vous pouvez retirer votre accord à tout moment.

[Modifier mes choix](#cookies)`,
      }),
    ],
  },
];

/* ─────────────── Offres ─────────────── */

export const productsSeed = [
  {
    slug: 'decennale',
    name: 'Assurance décennale',
    shortDescription:
      'Obligatoire pour les constructeurs : elle couvre pendant 10 ans après la réception les dommages qui compromettent la solidité de l’ouvrage ou le rendent impropre à sa destination.',
    seoTitle: 'Assurance décennale BTP : obligation, garanties, devis',
    seoDescription:
      'Assurance responsabilité civile décennale pour artisans et entreprises du bâtiment : qui est concerné, ce qu’elle couvre, comment obtenir votre attestation.',
    guarantees: [
      {
        title: 'Responsabilité décennale',
        description:
          'Dommages, même résultant d’un vice du sol, qui compromettent la solidité de l’ouvrage ou le rendent impropre à sa destination, pendant 10 ans à compter de la réception (articles 1792 et 1792-4-1 du Code civil).',
      },
      {
        title: 'Éléments d’équipement indissociables',
        description: 'Dommages affectant la solidité des éléments d’équipement faisant indissociablement corps avec l’ouvrage (article 1792-2 du Code civil).',
      },
      {
        title: 'Garanties complémentaires selon les contrats',
        description:
          'Certains contrats proposent aussi la garantie de bon fonctionnement, les dommages avant réception ou la RC Pro. Leur présence, leurs plafonds et franchises dépendent de l’assureur : ils figurent dans la proposition remise après étude.',
      },
    ],
    content: `## Qui doit souscrire une assurance décennale ?

Toute personne dont la responsabilité décennale peut être engagée sur le fondement des articles 1792 et suivants du Code civil doit être couverte par une assurance à l’ouverture du chantier (article L241-1 du Code des assurances). C’est le cas des artisans et entreprises qui réalisent des travaux de construction.

## Une attestation à joindre à vos devis

L’attestation d’assurance décennale doit être jointe aux devis et aux factures (article L243-2 du Code des assurances). Elle mentionne notamment les activités couvertes : elles doivent correspondre aux travaux que vous réalisez.

## Que risque-t-on sans assurance ?

Le défaut d’assurance décennale est puni de 6 mois d’emprisonnement et de 75 000 € d’amende (article L243-3 du Code des assurances), sans compter le coût des réparations restant à votre charge.

## Comment se passe la souscription avec nous ?

Vous faites votre demande en ligne, un conseiller étudie votre dossier, vous rappelle et vous présente la proposition de l’assureur. Le tarif et les conditions dépendent de vos activités, de votre expérience, de votre chiffre d’affaires et de vos antécédents.`,
    sections: [
      s('faq', { title: 'Questions sur la décennale', group: 'decennale', limit: 0 }),
      s('cta', { title: 'Votre attestation décennale', text: 'Faites votre demande : un conseiller étudie votre dossier.', buttonLabel: 'Faire mon devis', buttonHref: '/devis', showMascot: true }),
    ],
  },
  {
    slug: 'rc-pro',
    name: 'RC professionnelle',
    shortDescription:
      'Elle couvre les dommages corporels, matériels et immatériels causés à des tiers dans le cadre de votre activité, selon les conditions du contrat.',
    seoTitle: 'RC Pro BTP : responsabilité civile professionnelle des artisans',
    seoDescription:
      'Responsabilité civile professionnelle pour artisans du bâtiment : à quoi elle sert, ce qu’elle couvre, différence avec la décennale. Demande de devis en ligne.',
    guarantees: [
      {
        title: 'Dommages causés aux tiers',
        description:
          'Dommages corporels, matériels et immatériels causés à vos clients ou à des tiers pendant l’exécution de vos travaux ou du fait de votre activité, selon les plafonds du contrat.',
      },
      {
        title: 'Défense de vos intérêts',
        description: 'Selon les contrats, prise en charge de votre défense en cas de mise en cause de votre responsabilité.',
      },
      {
        title: 'Complément de la décennale',
        description:
          'La décennale couvre l’ouvrage après réception ; la RC Pro couvre les dommages causés à autrui pendant et du fait de l’activité. Les deux sont souvent proposées ensemble.',
      },
    ],
    content: `## À quoi sert la RC Pro ?

Pendant un chantier, un accident peut causer des dommages à votre client, à un voisin ou à un passant : dégât des eaux chez le client, chute d’un outil, incendie… La responsabilité civile professionnelle prend en charge ces dommages, dans les limites du contrat.

## Est-elle obligatoire ?

Pour la plupart des métiers du bâtiment, elle n’est pas imposée par la loi, mais elle est très souvent demandée par les clients, les maîtres d’ouvrage et les donneurs d’ordre.

## Ce que nous regardons avec vous

Vos activités, vos chantiers (particuliers, professionnels, sous-traitance), votre chiffre d’affaires et vos besoins de plafonds. Les garanties, plafonds et franchises dépendent de l’assureur et vous sont présentés après étude.`,
    sections: [
      s('faq', { title: 'Questions sur la RC Pro', group: 'rc-pro', limit: 0 }),
      s('cta', { title: 'Décennale et RC Pro ensemble ?', text: 'Indiquez-le dans votre demande : nous étudions les deux.', buttonLabel: 'Faire mon devis', buttonHref: '/devis', showMascot: true }),
    ],
  },
];

/* ─────────────── Métiers ─────────────── */

export const tradeCategoriesSeed = [
  { slug: 'gros-oeuvre', name: 'Gros œuvre et structure', description: 'Fondations, maçonnerie, charpente, couverture.' },
  { slug: 'second-oeuvre', name: 'Second œuvre et équipements', description: 'Plomberie, chauffage, électricité, plâtrerie, menuiserie.' },
  { slug: 'finitions', name: 'Finitions', description: 'Peinture, revêtements de sols et murs.' },
];

const tradeContent = (plural: string, travaux: string) => `## La décennale pour les ${plural}

Les travaux de ${travaux} peuvent engager votre responsabilité décennale lorsqu’ils relèvent des articles 1792 et suivants du Code civil. Dans ce cas, l’assurance correspondante est obligatoire dès l’ouverture du chantier.

## Ce que nous étudions avec vous

- les activités exactes que vous exercez, telles qu’elles figureront sur votre attestation ;
- votre expérience et vos qualifications ;
- votre chiffre d’affaires et votre historique d’assurance.

Les conditions d’acceptation, les garanties et le tarif dépendent de l’assureur et de votre dossier : ils vous sont présentés après étude, jamais avant.`;

export const tradesSeed = [
  { slug: 'macon', name: 'Maçon', plural: 'maçons', category: 'gros-oeuvre', naf: ['43.99C'], travaux: 'maçonnerie et de gros œuvre' },
  { slug: 'couvreur', name: 'Couvreur', plural: 'couvreurs', category: 'gros-oeuvre', naf: ['43.91B'], travaux: 'couverture et d’étanchéité de toiture' },
  { slug: 'charpentier', name: 'Charpentier', plural: 'charpentiers', category: 'gros-oeuvre', naf: ['43.91A'], travaux: 'charpente' },
  { slug: 'plombier-chauffagiste', name: 'Plombier chauffagiste', plural: 'plombiers chauffagistes', category: 'second-oeuvre', naf: ['43.22A', '43.22B'], travaux: 'plomberie, de chauffage et de climatisation' },
  { slug: 'electricien', name: 'Électricien', plural: 'électriciens', category: 'second-oeuvre', naf: ['43.21A'], travaux: 'installation électrique' },
  { slug: 'plaquiste', name: 'Plaquiste', plural: 'plaquistes', category: 'second-oeuvre', naf: ['43.31Z'], travaux: 'plâtrerie et de cloisons' },
  { slug: 'menuisier', name: 'Menuisier', plural: 'menuisiers', category: 'second-oeuvre', naf: ['43.32A'], travaux: 'menuiserie' },
  { slug: 'peintre', name: 'Peintre', plural: 'peintres', category: 'finitions', naf: ['43.34Z'], travaux: 'peinture et de revêtements' },
  { slug: 'carreleur', name: 'Carreleur', plural: 'carreleurs', category: 'finitions', naf: ['43.33Z'], travaux: 'carrelage et de revêtements de sols et murs' },
].map((t, i) => ({
  ...t,
  position: i,
  shortDescription: `Assurance décennale et RC Pro pour les ${t.plural}.`,
  content: tradeContent(t.plural, t.travaux),
}));

/* ─────────────── FAQ ─────────────── */

export const faqSeed = [
  {
    question: 'La décennale est-elle obligatoire ?',
    answer:
      'Oui pour les constructeurs, y compris les artisans, pour les travaux qui relèvent de la responsabilité décennale. Le défaut d’assurance est puni par la loi (jusqu’à 6 mois d’emprisonnement et 75 000 € d’amende).',
    groups: ['accueil', 'faq', 'decennale'],
  },
  {
    question: 'Dois-je joindre mon attestation à mes devis ?',
    answer: 'Oui. L’attestation d’assurance décennale se joint aux devis et aux factures.',
    groups: ['accueil', 'faq', 'decennale'],
  },
  {
    question: 'Sous combien de temps ai-je mon attestation ?',
    answer: 'Sous 2 heures à partir du moment où votre dossier est conforme.',
    groups: ['accueil', 'faq', 'devis'],
  },
  {
    question: 'J’ai été résilié, pouvez-vous m’aider ?',
    answer: 'Nous étudions votre situation. Indiquez-le à votre conseiller, avec le motif et la date de résiliation.',
    groups: ['accueil', 'faq', 'devis'],
  },
  {
    question: 'Mon entreprise est en création, est-ce possible ?',
    answer: 'Vous pouvez faire votre demande sans numéro SIREN. Votre conseiller vous indique les pièces nécessaires.',
    groups: ['accueil', 'faq', 'devis'],
  },
  {
    question: 'Êtes-vous un assureur ?',
    answer: 'Non. Nous sommes courtier : nous recherchons votre contrat auprès d’assureurs partenaires.',
    groups: ['accueil', 'faq'],
  },
  {
    question: 'Combien coûte une assurance décennale ?',
    answer:
      'Le tarif dépend notamment de vos activités, de votre chiffre d’affaires, de votre expérience et de vos antécédents. Nous ne communiquons aucun prix sans avoir étudié votre dossier.',
    groups: ['faq', 'devis', 'decennale'],
  },
  {
    question: 'Quelle différence entre la décennale et la RC Pro ?',
    answer:
      'La décennale couvre, pendant 10 ans après la réception, les dommages qui compromettent la solidité de l’ouvrage ou le rendent impropre à sa destination. La RC Pro couvre les dommages causés à des tiers pendant et du fait de votre activité.',
    groups: ['faq', 'decennale', 'rc-pro'],
  },
  {
    question: 'La RC Pro est-elle obligatoire dans le bâtiment ?',
    answer:
      'Pour la plupart des métiers du bâtiment, elle n’est pas imposée par la loi. Elle est cependant très souvent exigée par les clients et donneurs d’ordre.',
    groups: ['faq', 'rc-pro'],
  },
];

/* ─────────────── Guides ─────────────── */

export const articlesSeed = [
  {
    slug: 'attestation-decennale-mentions',
    title: 'Attestation décennale : à quoi sert-elle et que doit-elle contenir ?',
    excerpt: 'Document obligatoire à joindre à vos devis et factures, l’attestation décennale doit refléter exactement vos activités.',
    content: `L’attestation d’assurance décennale prouve à vos clients que vous êtes assuré pour les travaux que vous leur proposez.

## Une obligation sur vos devis et factures

Depuis la loi du 18 juin 2014, l’attestation doit être jointe aux devis et aux factures des professionnels soumis à l’obligation d’assurance décennale (article L243-2 du Code des assurances).

## Un contenu encadré

Un modèle d’attestation est fixé par arrêté. Elle mentionne notamment :

- l’identité de l’assureur et de l’assuré ;
- le numéro et la période de validité du contrat ;
- les activités couvertes ;
- la zone géographique couverte.

## Les activités : le point clé

Seules les activités déclarées et mentionnées sur l’attestation sont couvertes. Si vous réalisez un travail qui n’y figure pas, vous risquez de ne pas être assuré pour ce chantier. Signalez toute nouvelle activité à votre courtier avant de commencer.`,
  },
  {
    slug: 'decennale-ou-rc-pro',
    title: 'Décennale ou RC Pro : quelles différences pour un artisan ?',
    excerpt: 'Deux assurances complémentaires qui ne couvrent ni les mêmes dommages ni les mêmes périodes.',
    content: `Beaucoup d’artisans confondent les deux contrats. Ils sont pourtant complémentaires.

## La décennale : l’ouvrage, après la réception

Elle couvre pendant 10 ans à compter de la réception des travaux les dommages qui compromettent la solidité de l’ouvrage ou le rendent impropre à sa destination. Elle est obligatoire pour les constructeurs.

## La RC Pro : les dommages causés à autrui

Elle couvre les dommages causés à des tiers (clients, voisins, passants) pendant et du fait de votre activité. Elle n’est généralement pas obligatoire, mais souvent exigée par vos clients.

## En pratique

Les deux sont fréquemment proposées ensemble. Les garanties exactes, plafonds et franchises dépendent du contrat : lisez attentivement la proposition et posez vos questions à votre conseiller.`,
  },
];
