/**
 * BODACC — annonces commerciales (DILA, plateforme Opendatasoft, API Explore v2.1).
 * Accès anonyme, licence Etalab 2.0. Limites vérifiées : limit ≤ 100 et offset + limit ≤ 10 000,
 * d'où une lecture jour par jour (curseur « AAAA-MM-JJ|offset »).
 * Le BODACC ne publie pas le code NAF : chaque annonce est complétée par une source de
 * consultation (Sirene ou Recherche d'entreprises) avant d'être rapprochée d'une campagne.
 */
import { frenchTextDate, isoDate, onlyDigits } from '../normalize';
import { sourceJson } from '../engine/http';
import type { EventType } from '../types';
import type { CompanyRecord, Connector, SourceEvent, SourceRow } from './types';
import { ConfigError } from './types';

const BASE = 'https://bodacc-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/annonces-commerciales';
type Obj = Record<string, unknown>;

/** Familles d'annonces (familleavis) produisant chaque type d'événement. */
const FAMILIES: Partial<Record<EventType, string[]>> = {
  company_created: ['creation'],
  registered: ['creation', 'immatriculation'],
  activity_started: ['creation', 'immatriculation'],
  takeover: ['creation', 'immatriculation'],
  sale_transfer: ['vente'],
  goodwill_acquisition: ['vente'],
  modification: ['modification'],
  deregistration: ['radiation'],
  collective_procedure: ['collective'],
  liquidation: ['collective'],
};

export function bodaccFamilies(eventTypes: EventType[]): string[] {
  return [...new Set(eventTypes.flatMap((t) => FAMILIES[t] ?? []))];
}

function parseJson(v: unknown): Obj | null {
  if (v && typeof v === 'object') return v as Obj;
  if (typeof v !== 'string' || !v.trim()) return null;
  try {
    return JSON.parse(v) as Obj;
  } catch {
    return null;
  }
}

const nonEmpty = (v: unknown) => (typeof v === 'string' ? v.trim().length > 0 && v.trim() !== '[]' && v.trim() !== '{}' : Array.isArray(v) ? v.length > 0 : Boolean(v));

/** Traduit une annonce en événements, uniquement à partir des champs présents. */
export function bodaccEvents(r: Obj): SourceEvent[] {
  const fam = String(r.familleavis ?? '');
  const ref = String(r.id);
  const pub = isoDate(r.dateparution);
  const url = typeof r.url_complete === 'string' ? r.url_complete : null;
  const acte = parseJson(r.acte);
  const base = { publicationDate: pub, sourceUrl: url };
  const out: SourceEvent[] = [];
  const push = (type: EventType, effectiveDate: string | null, summary: string) => out.push({ ...base, type, effectiveDate, sourceRef: `${ref}:${type}`, summary });
  if (fam === 'creation' || fam === 'immatriculation') {
    const cat = (acte?.creation as Obj | undefined)?.categorieCreation;
    const label = typeof cat === 'string' ? cat : String(r.familleavis_lib ?? 'Immatriculation');
    if (fam === 'creation') push('company_created', isoDate(acte?.dateImmatriculation) ?? pub, label);
    push('registered', isoDate(acte?.dateImmatriculation) ?? pub, label);
    const start = isoDate(acte?.dateCommencementActivite);
    if (start) push('activity_started', start, 'Commencement d’activité déclaré');
    if (nonEmpty(r.listeprecedentexploitant)) push('takeover', isoDate(acte?.dateImmatriculation) ?? pub, 'Reprise : précédent exploitant mentionné');
  } else if (fam === 'vente') {
    push('sale_transfer', pub, String(r.familleavis_lib ?? 'Vente ou cession'));
    if (nonEmpty(r.listeprecedentproprietaire)) push('goodwill_acquisition', pub, 'Acquisition : précédent propriétaire mentionné');
  } else if (fam === 'modification') {
    push('modification', pub, typeof r.modificationsgenerales === 'string' ? r.modificationsgenerales.slice(0, 500) : 'Modification');
  } else if (fam === 'radiation') {
    push('deregistration', pub, 'Radiation');
  } else if (fam === 'collective') {
    const j = parseJson(r.jugement);
    const nature = typeof j?.nature === 'string' ? j.nature : '';
    push(/liquidation/i.test(nature) ? 'liquidation' : 'collective_procedure', frenchTextDate(j?.date) ?? pub, nature || 'Procédure collective');
  }
  return out;
}

export function bodaccSiren(r: Obj): string | null {
  const reg = Array.isArray(r.registre) ? r.registre : [];
  for (const v of reg) {
    const d = onlyDigits(String(v));
    if (d.length === 9) return d;
  }
  return null;
}

const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
const q = (v: string) => `"${v.replace(/"/g, '')}"`;

function base(src: SourceRow) {
  return String(src.config.baseUrl || BASE).replace(/\/+$/, '');
}

export const bodacc: Connector = {
  key: 'bodacc',
  label: 'BODACC — annonces commerciales',
  description:
    'Créations, immatriculations, ventes et cessions, modifications, radiations et procédures collectives publiées au BODACC. Chaque annonce est complétée par une source de consultation (NAF, adresse).',
  docUrl: 'https://bodacc-datadila.opendatasoft.com/explore/dataset/annonces-commerciales/api/',
  licence: 'Licence Ouverte 2.0 (Etalab)',
  compliance: [
    'Accès anonyme. 100 annonces par page, 10 000 au plus par fenêtre : lecture jour par jour.',
    'Le BODACC ne contient pas le code NAF : sélectionnez aussi une source de consultation dans la campagne.',
  ],
  capabilities: {
    collect: true,
    incremental: true,
    lookup: false,
    enrich: false,
    events: ['company_created', 'registered', 'activity_started', 'takeover', 'sale_transfer', 'goodwill_acquisition', 'modification', 'deregistration', 'collective_procedure', 'liquidation'],
  },
  credentialFields: [],
  configFields: [{ key: 'baseUrl', label: 'URL du jeu de données', type: 'url', help: BASE }],
  maxPageSize: 100,

  async test(ctx, src) {
    const { data } = await sourceJson<{ total_count: number }>(ctx, src.key, `${base(src)}/records?limit=1&select=id`, {}, { retries: 0 });
    return { ok: true, message: `Connexion réussie (${data?.total_count ?? 0} annonces disponibles).` };
  },

  async collectPage(ctx, src, query, cursor) {
    const families = bodaccFamilies(query.eventTypes);
    if (!families.length) throw new ConfigError('Aucun type d’événement de la campagne n’est publié au BODACC.');
    const from = query.from.slice(0, 10);
    const to = query.to.slice(0, 10);
    let [day, offStr] = (cursor ?? `${from}|0`).split('|') as [string, string];
    let offset = Number(offStr) || 0;
    const limit = Math.min(query.pageSize, 100);
    const where = [
      `dateparution = date'${day}'`,
      `familleavis in (${families.map(q).join(',')})`,
      query.departments.length ? `numerodepartement in (${query.departments.map(q).join(',')})` : null,
      query.criteria.postalCodes?.length ? `cp in (${query.criteria.postalCodes.map(q).join(',')})` : null,
    ]
      .filter(Boolean)
      .join(' AND ');
    const p = new URLSearchParams({ where, limit: String(limit), offset: String(offset), order_by: 'id' });
    const { data } = await sourceJson<{ total_count: number; results: Obj[] }>(ctx, src.key, `${base(src)}/records?${p}`);
    const results = data?.results ?? [];
    const bySiren = new Map<string, CompanyRecord>();
    for (const r of results) {
      const siren = bodaccSiren(r);
      if (!siren) continue;
      const events = bodaccEvents(r).filter((e) => query.eventTypes.includes(e.type));
      if (!events.length) continue;
      const rec = bySiren.get(siren) ?? { siren, fields: {}, events: [] };
      rec.events!.push(...events);
      bySiren.set(siren, rec);
    }
    let note: string | undefined;
    const total = data?.total_count ?? 0;
    if (total > 10000 && offset === 0) note = `${total} annonces le ${day} : seules les 10 000 premières sont accessibles (restreignez la zone).`;
    offset += results.length;
    let next: string | null;
    if (results.length === limit && offset + limit <= 10000 && offset < total) next = `${day}|${offset}`;
    else {
      day = nextDay(day);
      next = day <= to ? `${day}|0` : null;
    }
    return { records: [...bySiren.values()], nextCursor: next, total, note };
  },
};
