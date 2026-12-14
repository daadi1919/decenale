/** Catalogue des connecteurs disponibles. Aucun n'est activé tant qu'il n'est pas configuré. */
import { bodacc } from './bodacc';
import { inpiRne } from './inpi-rne';
import { inseeSirene } from './insee-sirene';
import { rechercheEntreprises } from './recherche-entreprises';
import type { Connector } from './types';

export const CONNECTORS: Connector[] = [inseeSirene, inpiRne, bodacc, rechercheEntreprises];

export const connectorFor = (key: string) => CONNECTORS.find((c) => c.key === key) ?? null;

/** Analyse des sites : connecteur d'enrichissement interne (pas d'API tierce). */
export const WEBSITE_SOURCE = { key: 'website', label: 'Site officiel de l’entreprise' };

/** Sources d'enrichissement sélectionnables dans un plan d'enrichissement. */
export const ENRICHMENT_SOURCES = [
  { key: 'inpi-rne', label: 'Noms de domaine déclarés au RNE (INPI)' },
  { key: 'website', label: 'Site officiel : mentions légales et page contact' },
] as const;
