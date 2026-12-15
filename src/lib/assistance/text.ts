/**
 * Textes de l'assistance (fichier pur) :
 * - anonymisation avant toute réutilisation générale (apprentissage, e-mails expurgés) ;
 * - rendu des réponses dynamiques avec une liste fermée de variables autorisées
 *   (aucune requête arbitraire : seules les valeurs préparées par le serveur sont insérées).
 */

/* ───────────── Anonymisation ───────────── */

export interface AnonymizeOptions {
  /** Noms propres connus à retirer (prénom, nom, raison sociale…). */
  names?: (string | null | undefined)[];
}

const RULES: [RegExp, string][] = [
  [/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/gi, '[IBAN]'],
  [/\b(?:\d[ -]?){13,19}\b/g, '[NUMÉRO DE CARTE]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[E-MAIL]'],
  [/(?:\+33|0033|\b0)[ .-]?[1-9](?:[ .-]?\d{2}){4}\b/g, '[TÉLÉPHONE]'],
  [/\b(?:mot de passe|password|mdp)\s*[:=]?\s*\S+/gi, '[MOT DE PASSE]'],
  [/\b\d{3}[ ]?\d{3}[ ]?\d{3}(?:[ ]?\d{5})?\b/g, '[SIREN/SIRET]'],
  [/\b\d{1,4}(?:bis|ter)?,?\s+(?:rue|avenue|av\.?|boulevard|bd|chemin|impasse|allée|allee|place|route|quai|cours)\s+[^,.\n]{2,60}/gi, '[ADRESSE]'],
  [/\b[A-Z]{1,5}[-/]?\d{4,}[-/A-Z0-9]*\b/g, '[RÉFÉRENCE]'],
  [/\b\d{5,}\b/g, '[NUMÉRO]'],
];

/** Retire les données personnelles et propres à un dossier ; le texte reste lisible. */
export function anonymize(text: string, opts: AnonymizeOptions = {}): string {
  let out = text;
  for (const [re, rep] of RULES) out = out.replace(re, rep);
  for (const n of opts.names ?? []) {
    const name = (n ?? '').trim();
    if (name.length < 2) continue;
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\b${esc}\\b`, 'gi'), '[NOM]');
  }
  return out;
}

/* ───────────── Variables autorisées ───────────── */

export const ANSWER_VARIABLES = [
  { key: 'client.prenom', label: 'Prénom du client', auth: true },
  { key: 'client.nom', label: 'Nom du client', auth: true },
  { key: 'client.email', label: 'E-mail du client', auth: true },
  { key: 'entreprise.raisonSociale', label: 'Raison sociale (entreprise principale)', auth: true },
  { key: 'entreprise.siren', label: 'SIREN (entreprise principale)', auth: true },
  { key: 'contrats.nombre', label: 'Nombre de contrats', auth: true },
  { key: 'contrats.liste', label: 'Liste des contrats (numéro, assureur, échéance)', auth: true },
  { key: 'contrat.numero', label: 'Numéro du contrat concerné', auth: true },
  { key: 'contrat.assureur', label: 'Assureur du contrat concerné', auth: true },
  { key: 'contrat.produit', label: 'Produit du contrat concerné', auth: true },
  { key: 'contrat.dateEffet', label: 'Date d’effet du contrat concerné', auth: true },
  { key: 'contrat.dateEcheance', label: 'Date d’échéance du contrat concerné', auth: true },
  { key: 'contrat.garanties', label: 'Garanties du contrat concerné (telles que saisies ou reçues)', auth: true },
  { key: 'sinistres.nombreEnCours', label: 'Nombre de sinistres en cours', auth: true },
  { key: 'sinistres.liste', label: 'Liste des sinistres (référence, statut)', auth: true },
  { key: 'sinistre.reference', label: 'Référence du dernier sinistre', auth: true },
  { key: 'sinistre.statut', label: 'Statut du dernier sinistre', auth: true },
  { key: 'attestations.liste', label: 'Attestations disponibles', auth: true },
  { key: 'conseiller.nom', label: 'Conseiller référent', auth: true },
  { key: 'cabinet.nom', label: 'Nom commercial du cabinet', auth: false },
  { key: 'cabinet.telephone', label: 'Téléphone du cabinet', auth: false },
  { key: 'cabinet.email', label: 'E-mail du cabinet', auth: false },
  { key: 'lien.espaceClient', label: 'Lien vers l’espace client', auth: false },
  { key: 'lien.declarerSinistre', label: 'Lien de déclaration de sinistre', auth: false },
  { key: 'lien.devis', label: 'Lien de demande de devis', auth: false },
] as const;
export type AnswerVariable = (typeof ANSWER_VARIABLES)[number]['key'];
const ALLOWED = new Set<string>(ANSWER_VARIABLES.map((v) => v.key));
const AUTH_ONLY = new Set<string>(ANSWER_VARIABLES.filter((v) => v.auth).map((v) => v.key));

/** Variable propre aux e-mails envoyés par un collaborateur depuis une conversation. */
export const STAFF_EMAIL_EXTRA_VARIABLES = ['conversation.reference'] as const;

/** Variables utilisées dans un texte (inconnues comprises, pour les signaler à l'administrateur). */
export function variablesIn(text: string): { known: string[]; unknown: string[]; needsAuth: boolean } {
  const all = [...new Set([...text.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]!))];
  const known = all.filter((v) => ALLOWED.has(v));
  return { known, unknown: all.filter((v) => !ALLOWED.has(v)), needsAuth: known.some((v) => AUTH_ONLY.has(v)) };
}

/** Insère uniquement les valeurs fournies ; une variable absente est remplacée par un texte neutre. */
export function renderAnswer(text: string, values: Partial<Record<string, string>>, extra: readonly string[] = []): string {
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k: string) => {
    if (!ALLOWED.has(k) && k !== 'conseiller' && !extra.includes(k)) return '';
    const v = values[k];
    return v === undefined || v === null || v === '' ? 'non renseigné' : v;
  });
}

/** Texte sûr pour l'affichage : le client ne voit jamais de HTML interprété. */
export function plain(text: string, max = 4000): string {
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, max);
}
