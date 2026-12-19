import 'server-only';
import { CONTACT_FIELDS, SYSTEM_VARIABLES, type MailSettings } from './config';
import { contactValues, SAMPLE_CONTACT } from './engine/render';
import { escapeHtml } from './text';
import { quoteUrl } from './server';
import type { MailCustomField } from '@/lib/db/schema';

/** Variables, valeurs fictives et valeurs de remplacement transmises à l'éditeur. */
export function editorContext(s: MailSettings, custom: MailCustomField[]) {
  const variables = [
    ...CONTACT_FIELDS.filter((f) => f.variable).map((f) => ({ key: f.variable!, label: f.label })),
    ...custom.filter((c) => c.active).map((c) => ({ key: c.key, label: `${c.label} (personnalisé)` })),
    ...SYSTEM_VARIABLES.map((v) => ({ key: v.key, label: v.label })),
  ];
  const sample: Record<string, string> = {
    ...contactValues(SAMPLE_CONTACT, custom),
    lien_devis: quoteUrl(s),
    lien_desinscription: '#desinscription',
    signature: escapeHtml(s.general.signature).replace(/\n/g, '<br>'),
    entreprise_expeditrice: s.general.companyName,
    adresse_legale: s.general.legalAddress,
  };
  const fallbacks: Record<string, string> = {};
  for (const c of custom) if (c.fallback) fallbacks[c.key] = c.fallback;
  Object.assign(fallbacks, s.general.fallbacks);
  return { variables, sample, fallbacks };
}
