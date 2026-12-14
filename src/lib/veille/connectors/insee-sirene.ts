/**
 * API Sirene 3.11 (INSEE). Documentation : portail-api.insee.fr (API Sirene, plan « Public »).
 * - Authentification : en-tête X-INSEE-Api-Key-Integration (clé gratuite, sans expiration).
 * - Recherche multicritère sur /siret (variables de l'unité légale = valeurs courantes),
 *   pagination par curseur (curseur * puis header.curseurSuivant), 1 000 résultats par page au plus.
 * - Mise à jour quotidienne : incrémental sur dateDernierTraitementEtablissement / UniteLegale.
 * - Unités en diffusion partielle (statutDiffusion = P) : leurs informations ne doivent pas
 *   être utilisées à des fins de prospection → opposition enregistrée.
 * - NAF 2025 : variables provisoires activitePrincipaleNAF25* jusqu'au 5 janvier 2027, date à
 *   laquelle activitePrincipale* passe en NAF 2025 (date modifiable dans la configuration).
 */
import { departmentFromCityCode, isoDate } from '../normalize';
import { sourceJson } from '../engine/http';
import type { CollectQuery, CompanyRecord, Connector, EstablishmentRecord, SourceRow } from './types';
import { ConfigError } from './types';

const BASE = 'https://api.insee.fr/api-sirene/3.11';

interface SireneHeader {
  statut: number;
  message: string;
  total?: number;
  nombre?: number;
  curseur?: string;
  curseurSuivant?: string;
}
type Obj = Record<string, unknown>;
interface SireneEtablissement extends Obj {
  siren: string;
  siret: string;
  statutDiffusionEtablissement?: string;
  dateCreationEtablissement?: string | null;
  etablissementSiege?: boolean;
  trancheEffectifsEtablissement?: string | null;
  uniteLegale?: Obj;
  adresseEtablissement?: Obj;
  periodesEtablissement?: Obj[];
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() && v !== '[ND]' ? v.trim() : null);

function base(src: SourceRow) {
  return String(src.config.baseUrl || BASE).replace(/\/+$/, '');
}

function headers(src: SourceRow) {
  const key = src.credentials.apiKey;
  if (!key) throw new ConfigError('Clé d’API INSEE manquante (Sources et API).');
  return { 'X-INSEE-Api-Key-Integration': key, accept: 'application/json' };
}

/** Le passage à la NAF 2025 des variables principales (5 janvier 2027 selon l'INSEE). */
function nafSwitched(src: SourceRow, now: Date) {
  const d = String(src.config.naf2025SwitchDate || '2027-01-05');
  return now.toISOString().slice(0, 10) >= d;
}

const quote = (v: string) => (/^[\w.*-]+$/.test(v) ? v : `"${v.replace(/"/g, '')}"`);
const orGroup = (field: string, values: string[]) => (values.length ? `(${values.map((v) => `${field}:${quote(v)}`).join(' OR ')})` : null);

/** Construit la requête multicritère (syntaxe de la documentation Sirene 3.11). */
export function buildSireneQuery(query: CollectQuery, opts: { switched: boolean; departments: string[] }): { q: string; notes: string[] } {
  const notes: string[] = [];
  const parts: string[] = [];
  const naf: string[] = [];
  for (const [nomenclature, codes] of Object.entries(query.nafByNomenclature)) {
    if (!codes.length) continue;
    const isNaf25 = /2025|NAF25/i.test(nomenclature);
    const isRev2 = /rev\.?\s*2|NAFRev2/i.test(nomenclature);
    if (isNaf25) naf.push(orGroup(opts.switched ? 'activitePrincipaleUniteLegale' : 'activitePrincipaleNAF25UniteLegale', codes)!);
    else if (isRev2) {
      if (opts.switched) notes.push('Codes NAF rév. 2 ignorés : depuis la bascule NAF 2025, utilisez les correspondances.');
      else naf.push(orGroup('activitePrincipaleUniteLegale', codes)!);
    } else notes.push(`Nomenclature « ${nomenclature} » non interrogeable dans Sirene : codes ignorés.`);
  }
  if (!naf.length) throw new ConfigError('Aucun code NAF interrogeable par l’API Sirene pour cette campagne.');
  parts.push(naf.length > 1 ? `(${naf.join(' OR ')})` : naf[0]!);

  const c = query.criteria;
  const withEstablishments = query.eventTypes.includes('establishment_created');
  if (query.mode === 'initial') {
    const range = `[${query.from} TO ${query.to}]`;
    parts.push(withEstablishments ? `(dateCreationUniteLegale:${range} OR dateCreationEtablissement:${range})` : `dateCreationUniteLegale:${range}`);
  } else {
    const range = `[${query.from.slice(0, 19)} TO ${query.to.slice(0, 19)}]`;
    parts.push(`(dateDernierTraitementUniteLegale:${range} OR dateDernierTraitementEtablissement:${range})`);
  }
  if (!withEstablishments) parts.push('etablissementSiege:true');
  const geo = [
    orGroup('codeCommuneEtablissement', opts.departments.map((d) => `${d}*`)),
    orGroup('codeCommuneEtablissement', c.communes ?? []),
    orGroup('codePostalEtablissement', c.postalCodes ?? []),
  ].filter((x): x is string => Boolean(x));
  if (geo.length) parts.push(geo.length > 1 ? `(${geo.join(' OR ')})` : geo[0]!);
  const lf = orGroup('categorieJuridiqueUniteLegale', c.legalForms ?? []);
  if (lf) parts.push(lf);
  const st = orGroup('etatAdministratifUniteLegale', c.adminStatuses ?? []);
  if (st) parts.push(st);
  return { q: parts.join(' AND '), notes };
}

function address(a?: Obj) {
  if (!a) return null;
  const line = [a.numeroVoieEtablissement, a.indiceRepetitionEtablissement, a.typeVoieEtablissement, a.libelleVoieEtablissement]
    .map(str)
    .filter(Boolean)
    .join(' ');
  return line || null;
}

function currentPeriod(e: SireneEtablissement): Obj {
  return (e.periodesEtablissement ?? []).find((p) => p.dateFin === null || p.dateFin === undefined) ?? e.periodesEtablissement?.[0] ?? {};
}

export function mapSirene(etabs: SireneEtablissement[], switched: boolean): CompanyRecord[] {
  const bySiren = new Map<string, CompanyRecord>();
  for (const e of etabs) {
    const ul = e.uniteLegale ?? {};
    const a = e.adresseEtablissement ?? {};
    const p = currentPeriod(e);
    const ulDiff = str(ul.statutDiffusionUniteLegale);
    const etDiff = str(e.statutDiffusionEtablissement);
    const est: EstablishmentRecord = {
      siret: e.siret,
      isHead: Boolean(e.etablissementSiege),
      name: str(p.denominationUsuelleEtablissement),
      enseigne: str(p.enseigne1Etablissement),
      address: address(a),
      postalCode: str(a.codePostalEtablissement),
      city: str(a.libelleCommuneEtablissement),
      cityCode: str(a.codeCommuneEtablissement),
      department: departmentFromCityCode(str(a.codeCommuneEtablissement)),
      nafCode: str(p.activitePrincipaleEtablissement),
      creationDate: isoDate(e.dateCreationEtablissement),
      adminStatus: str(p.etatAdministratifEtablissement),
      diffusionStatus: etDiff,
    };
    let rec = bySiren.get(e.siren);
    if (!rec) {
      const naf25 = !switched ? str(ul.activitePrincipaleNAF25UniteLegale) : null;
      const name = str(ul.denominationUniteLegale) ?? ([str(ul.prenom1UniteLegale), str(ul.nomUniteLegale)].filter(Boolean).join(' ') || null);
      rec = {
        siren: e.siren,
        fields: {
          name,
          commercialName: str(ul.denominationUsuelle1UniteLegale),
          sigle: str(ul.sigleUniteLegale),
          legalFormCode: str(ul.categorieJuridiqueUniteLegale),
          nafCode: str(ul.activitePrincipaleUniteLegale),
          nafNomenclature: str(ul.nomenclatureActivitePrincipaleUniteLegale),
          creationDate: isoDate(ul.dateCreationUniteLegale),
          adminStatus: str(ul.etatAdministratifUniteLegale),
          workforceRange: str(ul.trancheEffectifsUniteLegale),
          isSoleProprietor: str(ul.categorieJuridiqueUniteLegale) === '1000',
          diffusionStatus: ulDiff,
        },
        establishments: [],
        optOut: ulDiff === 'P' ? { reason: 'Diffusion partielle Sirene (statutDiffusionUniteLegale = P)' } : null,
      };
      if (naf25) rec.activities = [{ description: `Activité principale en NAF 2025 : ${naf25}`, codeApe: naf25, principal: true, source: 'insee-sirene' }];
      bySiren.set(e.siren, rec);
    }
    if (e.etablissementSiege) {
      Object.assign(rec.fields, {
        headSiret: e.siret,
        address: est.address,
        postalCode: est.postalCode,
        city: est.city,
        cityCode: est.cityCode,
        department: est.department,
        enseigne: est.enseigne,
      });
    }
    if (etDiff === 'P' && !rec.optOut) rec.optOut = { reason: 'Établissement en diffusion partielle Sirene' };
    rec.establishments!.push(est);
  }
  return [...bySiren.values()];
}

export const inseeSirene: Connector = {
  key: 'insee-sirene',
  label: 'INSEE — API Sirene',
  description:
    'Répertoire officiel des entreprises et établissements. Collecte par codes NAF, zone, forme juridique et dates ; synchronisation quotidienne sur la date de dernier traitement.',
  docUrl: 'https://portail-api.insee.fr/',
  licence: 'Licence Ouverte 2.0 (Etalab)',
  compliance: [
    'Clé gratuite : compte sur portail-api.insee.fr, application en mode simple, souscription au plan « Public ».',
    'Unités en diffusion partielle (P) : ni rediffusion complète ni prospection. Le module les marque « opposées à la prospection ».',
    'Données mises à jour chaque nuit : interroger après 10 h. Mises à jour gelées du 2 au 4 janvier.',
  ],
  capabilities: {
    collect: true,
    incremental: true,
    lookup: true,
    enrich: false,
    events: ['company_created', 'establishment_created', 'naf_change', 'main_activity_change', 'head_office_transfer', 'legal_form_change', 'name_change', 'cessation', 'reactivation'],
  },
  credentialFields: [{ key: 'apiKey', label: 'Clé d’API (X-INSEE-Api-Key-Integration)', secret: true, required: true }],
  configFields: [
    { key: 'baseUrl', label: 'URL de base', type: 'url', help: BASE },
    { key: 'naf2025SwitchDate', label: 'Date de bascule NAF 2025 (AAAA-MM-JJ)', help: '2027-01-05 selon l’INSEE' },
  ],
  maxPageSize: 1000,

  async test(ctx, src) {
    const { data } = await sourceJson<{ etatsDesServices?: { Collection: string; EtatCollection: string }[]; versionService?: string }>(
      ctx,
      src.key,
      `${base(src)}/informations`,
      { headers: headers(src) },
      { retries: 0 },
    );
    const states = (data?.etatsDesServices ?? []).map((s) => `${s.Collection} : ${s.EtatCollection}`).join(', ');
    return { ok: true, message: `Connexion réussie${data?.versionService ? ` (version ${data.versionService})` : ''}. ${states}` };
  },

  async collectPage(ctx, src, query, cursor) {
    const switched = nafSwitched(src, ctx.now());
    const { q, notes } = buildSireneQuery(query, { switched, departments: query.departments ?? [] });
    const body = new URLSearchParams({
      q,
      nombre: String(Math.min(query.pageSize, 1000)),
      curseur: cursor ?? '*',
      masquerValeursNulles: 'true',
    });
    const { status, data } = await sourceJson<{ header: SireneHeader; etablissements?: SireneEtablissement[] }>(
      ctx,
      src.key,
      `${base(src)}/siret`,
      { method: 'POST', headers: { ...headers(src), 'content-type': 'application/x-www-form-urlencoded' }, body },
      { okStatuses: [404], timeoutMs: 60000 },
    );
    if (status === 404 || !data) return { records: [], nextCursor: null, total: 0, note: notes.join(' ') || undefined };
    const etabs = data.etablissements ?? [];
    const next = data.header.curseurSuivant;
    const done = !etabs.length || !next || next === data.header.curseur;
    return { records: mapSirene(etabs, switched), nextCursor: done ? null : next!, total: data.header.total ?? null, note: notes.join(' ') || undefined };
  },

  async lookup(ctx, src, siren) {
    const body = new URLSearchParams({ q: `siren:${siren} AND etablissementSiege:true`, nombre: '1', masquerValeursNulles: 'true' });
    const { status, data } = await sourceJson<{ etablissements?: SireneEtablissement[] }>(
      ctx,
      src.key,
      `${base(src)}/siret`,
      { method: 'POST', headers: { ...headers(src), 'content-type': 'application/x-www-form-urlencoded' }, body },
      { okStatuses: [404] },
    );
    if (status === 404 || !data?.etablissements?.length) return null;
    return mapSirene(data.etablissements, nafSwitched(src, ctx.now()))[0] ?? null;
  },
};
