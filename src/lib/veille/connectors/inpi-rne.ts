/**
 * INPI — Registre national des entreprises (API formalités, documentation v4.0 de juin 2025).
 * - Connexion : POST /api/sso/login {username, password} → token (Authorization: Bearer).
 * - Consultation : GET /api/companies/{siren}.
 * - Différentiel : GET /api/companies/diff?from&to&pageSize (≤ 100)&searchAfter (curseur renvoyé
 *   dans l'en-tête pagination-search-after) ; 10 000 résultats au plus par requête.
 * - diffusionCommerciale = false : opposition du déclarant à l'usage commercial de ses données.
 * - diffusionINSEE = N : entreprise non diffusible, données non rediffusables.
 * Licence : les données à caractère personnel ne doivent pas être utilisées à des fins de
 * prospection (art. R. 123-320 du code de commerce) → voir les réglages de conformité.
 */
import { isoDate } from '../normalize';
import { sourceFetch, SourceHttpError } from '../engine/http';
import type { Ctx } from '../engine/context';
import type { CompanyRecord, Connector, EstablishmentRecord, PersonRecord, SourceEvent, SourceRow } from './types';
import { ConfigError } from './types';

const BASE = 'https://registre-national-entreprises.inpi.fr';
type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);

const tokens = new Map<string, { token: string; at: number }>();
const TOKEN_TTL = 50 * 60 * 1000;

function base(src: SourceRow) {
  return String(src.config.baseUrl || BASE).replace(/\/+$/, '');
}

async function login(ctx: Ctx, src: SourceRow, force = false): Promise<string> {
  const { username, password } = src.credentials;
  if (!username || !password) throw new ConfigError('Identifiants du compte INPI manquants (Sources et API).');
  const cacheKey = `${base(src)}|${username}`;
  const cached = tokens.get(cacheKey);
  if (!force && cached && Date.now() - cached.at < TOKEN_TTL) return cached.token;
  const res = await sourceFetch(ctx, src.key, `${base(src)}/api/sso/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  }, { retries: 0 });
  if (!res.ok) throw new SourceHttpError(src.key, res.status, `Connexion INPI refusée (HTTP ${res.status}).`);
  const data = (await res.json()) as { token?: string };
  if (!data.token) throw new SourceHttpError(src.key, res.status, 'Réponse de connexion INPI sans jeton.');
  tokens.set(cacheKey, { token: data.token, at: Date.now() });
  return data.token;
}

async function authed(ctx: Ctx, src: SourceRow, url: string, okStatuses: number[] = []) {
  let token = await login(ctx, src);
  let res = await sourceFetch(ctx, src.key, url, { headers: { authorization: `Bearer ${token}` } }, { okStatuses: [401, ...okStatuses], timeoutMs: 60000 });
  if (res.status === 401) {
    token = await login(ctx, src, true);
    res = await sourceFetch(ctx, src.key, url, { headers: { authorization: `Bearer ${token}` } }, { okStatuses, timeoutMs: 60000 });
  }
  return res;
}

/** Noms de domaine déclarés, où qu'ils figurent (identité ou établissements). */
function collectDomains(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => collectDomains(x, out));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v as Obj)) {
      if (k === 'nomsDeDomaine') arr(x).forEach((d) => str(d.nomDomaine) && out.add(str(d.nomDomaine)!.toLowerCase()));
      else collectDomains(x, out);
    }
  }
  return out;
}

function addressOf(a: Obj) {
  const ad = obj(a.adresse ?? a);
  const line = [ad.numVoie, ad.indiceRepetition, ad.typeVoie, ad.voie].map(str).filter(Boolean).join(' ');
  return { address: line || null, postalCode: str(ad.codePostal), city: str(ad.commune), cityCode: str(ad.codeInseeCommune) };
}

function establishment(e: Obj, isHead: boolean): EstablishmentRecord | null {
  const d = obj(e.descriptionEtablissement);
  const siret = str(d.siret);
  if (!siret) return null;
  const principal = arr(e.activites).find((a) => a.indicateurPrincipal === true || a.rolePrincipalPourEntreprise === true);
  return { siret, isHead, enseigne: str(d.enseigne), name: str(d.nomCommercial), nafCode: str(principal?.codeApe), ...addressOf(obj(e.adresse)) };
}

export function mapRne(company: Obj): CompanyRecord | null {
  const siren = str(company.siren);
  if (!siren) return null;
  const content = obj(company.content);
  const pm = obj(content.personneMorale);
  const pp = obj(content.personnePhysique);
  const ex = obj(content.exploitation);
  const block = Object.keys(pm).length ? pm : Object.keys(pp).length ? pp : ex;
  const identite = obj(block.identite);
  const ent = obj(identite.entreprise);
  const desc = obj(identite.description);
  const nature = obj(content.natureCreation);
  const head = obj(block.etablissementPrincipal);
  const others = arr(block.autresEtablissements);
  const activities = [head, ...others].flatMap((e) =>
    arr(e.activites).map((a) => ({
      description: str(a.descriptionDetaillee) ?? '',
      codeApe: str(a.codeApe),
      startDate: isoDate(a.dateDebut),
      principal: a.indicateurPrincipal === true || a.rolePrincipalPourEntreprise === true,
      source: 'inpi-rne',
    })),
  ).filter((a) => a.description || a.codeApe);
  const people: PersonRecord[] = arr(obj(block.composition).pouvoirs).flatMap((p): PersonRecord[] => {
    const ind = obj(obj(p.individu).descriptionPersonne);
    const pmDir = obj(p.entreprise);
    const roleCode = str(p.roleEntreprise);
    const role = str(p.libelleRoleEntreprise);
    if (Object.keys(ind).length) {
      const prenoms = Array.isArray(ind.prenoms) ? (ind.prenoms as string[]).join(' ') : str(ind.prenoms);
      return [{ kind: 'person', lastName: str(ind.nomUsage) ?? str(ind.nom), firstNames: prenoms, role, roleCode, startDate: isoDate(ind.dateEffetRoleDeclarant ?? p.dateEffet) }];
    }
    if (Object.keys(pmDir).length) return [{ kind: 'company', denomination: str(pmDir.denomination), legalSiren: str(pmDir.siren), role, roleCode, startDate: isoDate(p.dateEffet) }];
    return [];
  });
  const entrepreneur = obj(obj(identite.entrepreneur).descriptionPersonne);
  if (Object.keys(entrepreneur).length && !people.length) {
    const prenoms = Array.isArray(entrepreneur.prenoms) ? (entrepreneur.prenoms as string[]).join(' ') : null;
    people.push({ kind: 'person', lastName: str(entrepreneur.nomUsage) ?? str(entrepreneur.nom), firstNames: prenoms, role: 'Entrepreneur individuel' });
  }
  const headEst = establishment(head, true);
  const events: SourceEvent[] = arr(company.historique).slice(-50).map((h) => ({
    // Les codes d'événement RNE ne sont pas traduits automatiquement : l'événement est conservé
    // comme « modification » avec son libellé officiel. Création détectée par les dates.
    type: 'modification',
    effectiveDate: isoDate(h.dateIntegration),
    publicationDate: isoDate(h.dateIntegration),
    sourceRef: `${siren}:${str(h.numeroLiasse) ?? str(h.dateIntegration)}:${str(h.codeEvenement) ?? ''}`,
    summary: [str(h.codeEvenement), str(h.libelleEvenement)].filter(Boolean).join(' — '),
  }));
  const capital = desc.montantCapital;
  return {
    siren,
    fields: {
      name: str(ent.denomination) ?? (str(entrepreneur.nom) ? [Array.isArray(entrepreneur.prenoms) ? (entrepreneur.prenoms as string[])[0] : null, str(entrepreneur.nom)].filter(Boolean).join(' ') : null),
      commercialName: str(ent.nomCommercial),
      sigle: str(desc.sigle),
      legalFormCode: str(ent.formeJuridique) ?? str(nature.formeJuridique),
      capitalAmount: typeof capital === 'number' || typeof capital === 'string' ? String(capital) : null,
      capitalCurrency: str(desc.deviseCapital),
      nafCode: str(ent.codeApe) ?? headEst?.nafCode ?? null,
      creationDate: isoDate(nature.dateCreation),
      headSiret: headEst?.siret ?? null,
      ...addressOf(obj(block.adresseEntreprise)),
      isSoleProprietor: Object.keys(pp).length > 0,
    },
    establishments: [headEst, ...others.map((e) => establishment(e, false))].filter((e): e is EstablishmentRecord => e !== null),
    people: company.diffusionCommerciale === false ? people.map((p) => ({ ...p, optOut: true })) : people,
    activities,
    domains: [...collectDomains(content)],
    events,
    optOut: company.diffusionCommerciale === false ? { reason: 'Opposition à la diffusion commerciale déclarée au RNE' } : null,
    restricted: str(company.diffusionINSEE) === 'N',
  };
}

export const inpiRne: Connector = {
  key: 'inpi-rne',
  label: 'INPI — Registre national des entreprises',
  description: 'Données d’immatriculation : dirigeants déclarés, activités, établissements, noms de domaine déclarés, opposition commerciale.',
  docUrl: 'https://data.inpi.fr/content/editorial/Acces_API_Entreprises',
  licence: 'Licence INPI de réutilisation des données du RNE',
  compliance: [
    'Compte gratuit sur data.inpi.fr (accès API à demander).',
    'Licence : interdiction d’utiliser les données personnelles (dirigeants) à des fins de prospection, notamment commerciale.',
    'diffusionCommerciale = false : opposition respectée (aucune opportunité, aucun transfert).',
    'diffusionINSEE = N : données non rediffusables (exclues des exports).',
  ],
  capabilities: { collect: true, incremental: true, lookup: true, enrich: true, events: ['modification'] },
  credentialFields: [
    { key: 'username', label: 'Identifiant (adresse e-mail du compte)', required: true },
    { key: 'password', label: 'Mot de passe', secret: true, required: true },
  ],
  configFields: [{ key: 'baseUrl', label: 'URL de base', type: 'url', help: `${BASE} (test : registre-national-entreprises-pprod.inpi.fr)` }],
  maxPageSize: 100,

  async test(ctx, src) {
    await login(ctx, src, true);
    return { ok: true, message: 'Connexion au RNE réussie (jeton obtenu).' };
  },

  async collectPage(ctx, src, query, cursor) {
    const p = new URLSearchParams({ from: query.from.slice(0, 10), to: query.to.slice(0, 10), pageSize: String(Math.min(query.pageSize, 100)) });
    if (cursor) p.set('searchAfter', cursor);
    for (const z of query.criteria.postalCodes ?? []) p.append('zipCodes[]', z);
    for (const d of query.departments) p.append('zipCodes[]', d);
    const res = await authed(ctx, src, `${base(src)}/api/companies/diff?${p}`);
    if (!res.ok) throw new SourceHttpError(src.key, res.status, `HTTP ${res.status} sur le différentiel RNE`);
    const list = (await res.json()) as Obj[];
    const next = res.headers.get('pagination-search-after');
    // Pas de filtre NAF côté API : le rapprochement avec la campagne se fait localement.
    const records = (Array.isArray(list) ? list : []).map(mapRne).filter((r): r is CompanyRecord => r !== null);
    return { records, nextCursor: list.length && next && next !== cursor ? next : null };
  },

  async lookup(ctx, src, siren) {
    const res = await authed(ctx, src, `${base(src)}/api/companies/${siren}`, [404]);
    if (res.status === 404) return null;
    if (!res.ok) throw new SourceHttpError(src.key, res.status, `HTTP ${res.status} sur la consultation RNE`);
    return mapRne((await res.json()) as Obj);
  },
};
