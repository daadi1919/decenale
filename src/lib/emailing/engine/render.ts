/**
 * Contenu personnalisé d'un e-mail à partir d'une version de modèle et d'un contact.
 * Un e-mail contenant une variable non résolue n'est jamais produit (résultat « missing »).
 * Le pied de page légal (identité de l'expéditeur, motif, désinscription) est toujours ajouté ;
 * le lien de désinscription y figure si le modèle ne l'insère pas lui-même. Fichier pur.
 */
import type { MailSettings } from '../config';
import { escapeHtml, hasUnsubscribeVariable, htmlToText, legalFooter, renderTemplate, wrapEmailHtml } from '../text';

export interface RenderContact {
  civility?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  companyName?: string | null;
  commercialName?: string | null;
  jobTitle?: string | null;
  email?: string | null;
  phone?: string | null;
  siren?: string | null;
  siret?: string | null;
  nafCode?: string | null;
  activity?: string | null;
  address?: string | null;
  postalCode?: string | null;
  city?: string | null;
  department?: string | null;
  website?: string | null;
  customFields?: Record<string, string> | null;
}

export interface CustomFieldDef {
  key: string;
  fallback: string;
}

export function contactValues(c: RenderContact, customDefs: CustomFieldDef[]): Record<string, string> {
  const v: Record<string, string> = {
    civilite: c.civility ?? '',
    prenom: c.firstName ?? '',
    nom: c.lastName ?? '',
    raison_sociale: c.companyName ?? '',
    nom_commercial: c.commercialName ?? '',
    fonction: c.jobTitle ?? '',
    email: c.email ?? '',
    telephone: c.phone ?? '',
    siren: c.siren ?? '',
    siret: c.siret ?? '',
    code_naf: c.nafCode ?? '',
    activite: c.activity ?? '',
    adresse: c.address ?? '',
    code_postal: c.postalCode ?? '',
    ville: c.city ?? '',
    departement: c.department ?? '',
    site_internet: c.website ?? '',
  };
  for (const d of customDefs) v[d.key] = c.customFields?.[d.key] ?? '';
  return v;
}

export type RenderedMessage = { ok: true; subject: string; html: string; text: string } | { ok: false; missing: string[] };

export function renderMessage(opts: {
  version: { subject: string; html: string; text: string };
  contact: RenderContact;
  customDefs: CustomFieldDef[];
  settings: MailSettings;
  unsubscribeUrl: string;
  quoteUrl: string;
}): RenderedMessage {
  const g = opts.settings.general;
  const fallbacks: Record<string, string> = {};
  for (const d of opts.customDefs) if (d.fallback) fallbacks[d.key] = d.fallback;
  Object.assign(fallbacks, g.fallbacks);
  const base = contactValues(opts.contact, opts.customDefs);
  const signatureText = g.signature.trim();
  const values: Record<string, string> = {
    ...base,
    lien_devis: opts.quoteUrl,
    lien_desinscription: opts.unsubscribeUrl,
    signature: signatureText,
    entreprise_expeditrice: g.companyName,
    adresse_legale: g.legalAddress,
  };
  const htmlValues = { ...values, signature: escapeHtml(signatureText).replace(/\n/g, '<br>'), lien_desinscription: escapeHtml(opts.unsubscribeUrl), lien_devis: escapeHtml(opts.quoteUrl) };
  const subject = renderTemplate(opts.version.subject, values, { fallbacks });
  const html = renderTemplate(opts.version.html, htmlValues, { html: true, fallbacks, rawHtml: ['signature', 'lien_desinscription', 'lien_devis'] });
  const textSource = opts.version.text.trim() ? opts.version.text : htmlToText(opts.version.html);
  const text = renderTemplate(textSource, values, { fallbacks });
  const missing = [...new Set([...subject.missing, ...html.missing, ...text.missing])];
  if (missing.length) return { ok: false, missing };
  if (!subject.output.trim()) return { ok: false, missing: ['objet'] };
  const footer = legalFooter({
    companyName: g.companyName,
    legalAddress: g.legalAddress,
    unsubscribeUrl: opts.unsubscribeUrl,
    includeLink: !hasUnsubscribeVariable(opts.version.html),
  });
  const textFooter = legalFooter({ companyName: g.companyName, legalAddress: g.legalAddress, unsubscribeUrl: opts.unsubscribeUrl, includeLink: !hasUnsubscribeVariable(textSource) }).text;
  return {
    ok: true,
    subject: subject.output.replace(/\s+/g, ' ').trim().slice(0, 300),
    html: wrapEmailHtml(html.output, { footerHtml: footer.html }),
    text: `${text.output.trim()}\n\n--\n${textFooter}`,
  };
}

/** Contact fictif pour la prévisualisation. */
export const SAMPLE_CONTACT: RenderContact = {
  civility: 'M.',
  firstName: 'Jean',
  lastName: 'Exemple',
  companyName: 'Exemple Bâtiment SARL',
  commercialName: 'Exemple Rénovation',
  jobTitle: 'Gérant',
  email: 'jean.exemple@example.com',
  phone: '01 23 45 67 89',
  siren: '123456789',
  siret: '12345678900012',
  nafCode: '43.21A',
  activity: 'Travaux d’installation électrique',
  address: '1 rue de l’Exemple',
  postalCode: '95000',
  city: 'Cergy',
  department: '95',
  website: 'https://example.com',
};
