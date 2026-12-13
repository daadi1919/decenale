import type { CompanyInfo, CompanyLookupProvider } from './types';

const LEGAL_FORMS: Record<string, string> = {
  '1000': 'Entrepreneur individuel',
  '5498': 'EURL',
  '5499': 'SARL',
  '5710': 'SAS',
  '5720': 'SASU',
};

interface ApiDirigeant {
  type_dirigeant?: string;
  nom?: string;
  prenoms?: string;
  qualite?: string;
}
interface ApiResult {
  siren: string;
  nom_raison_sociale?: string;
  nom_complet?: string;
  nature_juridique?: string;
  activite_principale?: string;
  date_creation?: string;
  etat_administratif?: string;
  siege?: { adresse?: string; code_postal?: string; libelle_commune?: string; siret?: string };
  dirigeants?: ApiDirigeant[];
}

const visible = (v: unknown) => (typeof v === 'string' && v && !v.includes('NON-DIFFUSIBLE') ? v : '');
const titleCase = (v: string) => v.toLowerCase().replace(/(^|[ '-])\p{L}/gu, (c) => c.toUpperCase());

export function normalizeResult(e: ApiResult): CompanyInfo {
  const people = (e.dirigeants ?? []).filter((d) => d.type_dirigeant === 'personne physique');
  const chief =
    people.find((d) => /président|gérant/i.test(d.qualite ?? '')) ?? (people.length === 1 ? people[0] : undefined);
  return {
    siren: e.siren,
    siret: e.siege?.siret,
    name: visible(e.nom_raison_sociale) || visible(e.nom_complet),
    legalForm: LEGAL_FORMS[e.nature_juridique ?? ''] ?? 'Autre',
    address: visible(e.siege?.adresse),
    postalCode: visible(e.siege?.code_postal),
    city: visible(e.siege?.libelle_commune),
    creationDate: visible(e.date_creation),
    nafCode: e.activite_principale ?? '',
    active: e.etat_administratif === 'A',
    directorFirstName: chief && visible(chief.nom) ? titleCase((chief.prenoms ?? '').split(' ')[0] ?? '') : '',
    directorLastName: chief ? titleCase(visible(chief.nom)) : '',
  };
}

export const rechercheEntreprises: CompanyLookupProvider = {
  id: 'recherche-entreprises.api.gouv.fr',
  async lookup(sirenOrSiret) {
    const siren = sirenOrSiret.slice(0, 9);
    const res = await fetch(`https://recherche-entreprises.api.gouv.fr/search?q=${siren}&page=1&per_page=5`, {
      signal: AbortSignal.timeout(6000),
      headers: { accept: 'application/json' },
      next: { revalidate: 86400 },
    });
    if (!res.ok) throw new Error(`Recherche entreprises : HTTP ${res.status}`);
    const json = (await res.json()) as { results?: ApiResult[] };
    const found = (json.results ?? []).find((r) => r.siren === siren);
    return found ? normalizeResult(found) : null;
  },
};
