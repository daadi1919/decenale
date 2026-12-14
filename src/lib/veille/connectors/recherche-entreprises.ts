/**
 * API Recherche d'entreprises (DINUM) — https://recherche-entreprises.api.gouv.fr/docs/
 * Accès libre, sans clé ; 7 requêtes par seconde et par adresse IP (429 + Retry-After).
 * Filtres officiels utilisés : activite_principale, departement, code_postal, code_commune,
 * nature_juridique (listes séparées par des virgules), etat_administratif, page, per_page (25 max).
 * L'API ne propose aucun filtre sur la date de création : la fenêtre de dates est appliquée
 * localement après lecture (balayage complet du périmètre NAF × zone).
 * Les entreprises non diffusibles ne sont pas exposées par l'API.
 */
import { departmentFromCityCode, departmentFromPostalCode, isoDate } from '../normalize';
import { sourceJson } from '../engine/http';
import type { CompanyRecord, Connector, PersonRecord, SourceRow } from './types';
import { ConfigError } from './types';

const BASE = 'https://recherche-entreprises.api.gouv.fr';
type Obj = Record<string, unknown>;
/** Valeur publiée, en écartant les marqueurs de non-diffusion (« [NON-DIFFUSIBLE] », « [ND] »). */
const str = (v: unknown) => (typeof v === 'string' && v.trim() && !/^\[(NON-DIFFUSIBLE|ND)\]$/i.test(v.trim()) ? v.trim() : null);

function base(src: SourceRow) {
  return String(src.config.baseUrl || BASE).replace(/\/+$/, '');
}

export function mapRechercheResult(r: Obj): CompanyRecord {
  const siege = (r.siege ?? {}) as Obj;
  const cityCode = str(siege.commune);
  const postal = str(siege.code_postal);
  const people: PersonRecord[] = ((r.dirigeants as Obj[] | undefined) ?? []).map((d) =>
    d.type_dirigeant === 'personne morale'
      ? { kind: 'company', denomination: str(d.denomination), legalSiren: str(d.siren), role: str(d.qualite) }
      : { kind: 'person', lastName: str(d.nom), firstNames: str(d.prenoms), role: str(d.qualite) },
  );
  const enseignes = (siege.liste_enseignes as string[] | null) ?? [];
  const opposition = r.opposition_diffusion_commerciale === true;
  // Statut de diffusion autre que « O » : unité non diffusible ou partiellement diffusible.
  const diffusion = typeof r.statut_diffusion === 'string' ? r.statut_diffusion : null;
  const restricted = diffusion !== null && diffusion !== 'O';
  return {
    siren: String(r.siren),
    fields: {
      name: str(r.nom_raison_sociale) ?? str(r.nom_complet),
      sigle: str(r.sigle),
      commercialName: str(siege.nom_commercial),
      enseigne: enseignes[0] ?? null,
      legalFormCode: str(r.nature_juridique),
      nafCode: str(r.activite_principale),
      creationDate: isoDate(r.date_creation),
      activityStartDate: isoDate(siege.date_debut_activite),
      adminStatus: str(r.etat_administratif),
      headSiret: str(siege.siret),
      address: str(siege.adresse),
      postalCode: postal,
      city: str(siege.libelle_commune),
      cityCode,
      department: str(siege.departement) ?? departmentFromCityCode(cityCode) ?? departmentFromPostalCode(postal),
      region: str(siege.region),
      workforceRange: str(r.tranche_effectif_salarie),
      diffusionStatus: str(r.statut_diffusion),
    },
    establishments: str(siege.siret)
      ? [
          {
            siret: String(siege.siret),
            isHead: true,
            address: str(siege.adresse),
            postalCode: postal,
            city: str(siege.libelle_commune),
            cityCode,
            department: str(siege.departement) ?? departmentFromCityCode(cityCode),
            nafCode: str(siege.activite_principale),
            creationDate: isoDate(siege.date_creation),
            adminStatus: str(siege.etat_administratif),
            enseigne: enseignes[0] ?? null,
          },
        ]
      : [],
    people,
    optOut: opposition
      ? { reason: 'Opposition à la diffusion commerciale (annuaire des entreprises)' }
      : restricted
        ? { reason: `Diffusion restreinte des données (statut_diffusion = ${diffusion})` }
        : null,
  };
}

interface Payload {
  results: Obj[];
  total_results: number;
  page: number;
  total_pages: number;
}

export const rechercheEntreprises: Connector = {
  key: 'recherche-entreprises',
  label: 'API Recherche d’entreprises',
  description:
    'Annuaire des entreprises de l’État (données Sirene + RNE). Utile pour compléter une fiche par SIREN et pour des collectes ciblées : pas de filtre de date, la fenêtre est appliquée localement.',
  docUrl: 'https://recherche-entreprises.api.gouv.fr/docs/',
  licence: 'Licence Ouverte 2.0 (Etalab)',
  compliance: [
    'Accès libre, limité à 7 requêtes par seconde.',
    'Les entreprises non diffusibles ne sont pas exposées ; l’opposition à la diffusion commerciale est reprise.',
    'Résultats d’une recherche plafonnés par l’API : collecte réservée aux périmètres restreints.',
  ],
  capabilities: { collect: true, incremental: false, lookup: true, enrich: false, events: ['company_created'] },
  credentialFields: [],
  configFields: [{ key: 'baseUrl', label: 'URL de base', type: 'url', help: BASE }],
  maxPageSize: 25,

  async test(ctx, src) {
    const { data } = await sourceJson<Payload>(ctx, src.key, `${base(src)}/search?q=552081317&per_page=1`, {}, { retries: 0 });
    return { ok: Boolean(data), message: `Connexion réussie (${data?.total_results ?? 0} résultat pour le SIREN de test).` };
  },

  async collectPage(ctx, src, query, cursor) {
    const codes = Object.entries(query.nafByNomenclature)
      .filter(([n]) => !/2025|NAF25/i.test(n))
      .flatMap(([, c]) => c);
    if (!codes.length) throw new ConfigError('Cette API filtre sur le code NAF rév. 2 : aucun code compatible dans la campagne.');
    const page = Number(cursor ?? '1');
    const p = new URLSearchParams({ activite_principale: codes.join(','), per_page: String(Math.min(query.pageSize, 25)), page: String(page) });
    const c = query.criteria;
    if (query.departments.length) p.set('departement', query.departments.join(','));
    if (c.postalCodes?.length) p.set('code_postal', c.postalCodes.join(','));
    if (c.communes?.length) p.set('code_commune', c.communes.join(','));
    if (c.legalForms?.length) p.set('nature_juridique', c.legalForms.join(','));
    if (c.adminStatuses?.length === 1) p.set('etat_administratif', c.adminStatuses[0]!);
    const { data } = await sourceJson<Payload>(ctx, src.key, `${base(src)}/search?${p}`);
    const from = query.from.slice(0, 10);
    const to = query.to.slice(0, 10);
    const records = (data?.results ?? [])
      .filter((r) => {
        const d = query.mode === 'initial' ? str(r.date_creation) : (str(r.date_mise_a_jour_insee) ?? str(r.date_mise_a_jour_rne) ?? str(r.date_mise_a_jour));
        return d !== null && d.slice(0, 10) >= from && d.slice(0, 10) <= to;
      })
      .map(mapRechercheResult);
    const more = data && data.page < data.total_pages;
    return {
      records,
      nextCursor: more ? String(page + 1) : null,
      total: data?.total_results ?? null,
      note: page === 1 && data && data.total_results > 10000 ? `${data.total_results} entreprises dans le périmètre : l’API ne permet pas de toutes les parcourir, restreignez la zone.` : undefined,
    };
  },

  async lookup(ctx, src, siren) {
    const { data } = await sourceJson<Payload>(ctx, src.key, `${base(src)}/search?q=${siren}&per_page=1`);
    const r = data?.results?.find((x) => String(x.siren) === siren);
    return r ? mapRechercheResult(r) : null;
  },
};
