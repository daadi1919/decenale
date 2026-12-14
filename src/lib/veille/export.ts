import 'server-only';
/**
 * Exports de la veille : entreprises, opportunités, événements. Colonnes au choix,
 * filtres identiques aux listes. Les dirigeants ne sont exportés que si le réglage de
 * conformité l'autorise ; les entreprises non diffusibles (diffusionINSEE = N) sont exclues.
 */
import { and, desc, eq, inArray, not, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { veilleCampaigns, veilleCompanies, veilleContacts, veilleEvents, veilleMandates, veilleOpportunities, veilleOpportunityStatuses, veillePeople, veillePriorities, leads } from '@/lib/db/schema';
import { eventLabel, label, TRANSFER_STATUSES } from './types';
import { companyWhere, opportunityWhere, parseCompanyFilters, parseEventFilters, parseOpportunityFilters, listEvents } from './queries';
import { formatPhoneFr } from './normalize';

type Row = Record<string, string | number | null>;
export interface ColumnDef {
  key: string;
  label: string;
  personal?: boolean;
}

const RESTRICTED = 'Entreprise non diffusible%';

export const EXPORT_ENTITIES = {
  entreprises: {
    label: 'Entreprises',
    columns: [
      { key: 'siren', label: 'SIREN' },
      { key: 'nom', label: 'Dénomination' },
      { key: 'nomCommercial', label: 'Nom commercial' },
      { key: 'naf', label: 'Code NAF' },
      { key: 'activite', label: 'Activité principale' },
      { key: 'formeJuridique', label: 'Forme juridique' },
      { key: 'dateCreation', label: 'Date de création' },
      { key: 'etat', label: 'État administratif' },
      { key: 'siret', label: 'SIRET du siège' },
      { key: 'adresse', label: 'Adresse' },
      { key: 'codePostal', label: 'Code postal' },
      { key: 'commune', label: 'Commune' },
      { key: 'departement', label: 'Département' },
      { key: 'telephone', label: 'Téléphone professionnel' },
      { key: 'email', label: 'E-mail professionnel' },
      { key: 'site', label: 'Site internet' },
      { key: 'score', label: 'Score' },
      { key: 'priorite', label: 'Priorité' },
      { key: 'qualification', label: 'Qualification' },
      { key: 'enrichissement', label: 'Enrichissement' },
      { key: 'opposition', label: 'Opposition à la prospection' },
      { key: 'sources', label: 'Sources' },
      { key: 'detecteeLe', label: 'Détectée le' },
      { key: 'dirigeants', label: 'Dirigeants (données personnelles)', personal: true },
    ] as ColumnDef[],
  },
  opportunites: {
    label: 'Opportunités',
    columns: [
      { key: 'reference', label: 'Référence' },
      { key: 'siren', label: 'SIREN' },
      { key: 'entreprise', label: 'Entreprise' },
      { key: 'evenement', label: 'Événement' },
      { key: 'dateEvenement', label: 'Date de l’événement' },
      { key: 'campagne', label: 'Campagne' },
      { key: 'score', label: 'Score' },
      { key: 'priorite', label: 'Priorité' },
      { key: 'statut', label: 'Statut' },
      { key: 'transfert', label: 'Transfert' },
      { key: 'demande', label: 'Demande liée' },
      { key: 'notes', label: 'Notes' },
      { key: 'creeeLe', label: 'Créée le' },
    ] as ColumnDef[],
  },
  evenements: {
    label: 'Événements',
    columns: [
      { key: 'type', label: 'Type' },
      { key: 'siren', label: 'SIREN' },
      { key: 'entreprise', label: 'Entreprise' },
      { key: 'dateEffet', label: 'Date d’effet' },
      { key: 'datePublication', label: 'Date de publication' },
      { key: 'detecteLe', label: 'Détecté le' },
      { key: 'source', label: 'Source' },
      { key: 'resume', label: 'Résumé' },
      { key: 'lien', label: 'Lien source' },
      { key: 'traitement', label: 'Traitement' },
    ] as ColumnDef[],
  },
} as const;
export type ExportEntity = keyof typeof EXPORT_ENTITIES;

const MAX_ROWS = 10000;
const d = (v: Date | null) => (v ? v.toISOString().slice(0, 10) : null);

async function companyRows(sp: Record<string, string | string[] | undefined>, withOfficers: boolean): Promise<Row[]> {
  const where = and(companyWhere(parseCompanyFilters(sp)), not(sql`coalesce(${veilleCompanies.optOutReason}, '') like ${RESTRICTED}`));
  const rows = await db
    .select({ c: veilleCompanies, priority: veillePriorities.label })
    .from(veilleCompanies)
    .leftJoin(veillePriorities, eq(veillePriorities.id, veilleCompanies.priorityId))
    .where(where)
    .orderBy(desc(veilleCompanies.firstDetectedAt))
    .limit(MAX_ROWS);
  const ids = rows.map((r) => r.c.id);
  const contacts = ids.length
    ? await db
        .select()
        .from(veilleContacts)
        .where(and(inArray(veilleContacts.companyId, ids), inArray(veilleContacts.kind, ['phone', 'email', 'website']), not(eq(veilleContacts.verificationStatus, 'invalid'))))
        .orderBy(desc(veilleContacts.manual), desc(veilleContacts.confidence))
    : [];
  const officers =
    withOfficers && ids.length
      ? await db
          .select({ companyId: veilleMandates.companyId, lastName: veillePeople.lastName, firstNames: veillePeople.firstNames, denomination: veillePeople.denomination, role: veilleMandates.role })
          .from(veilleMandates)
          .innerJoin(veillePeople, eq(veillePeople.id, veilleMandates.personId))
          .where(and(inArray(veilleMandates.companyId, ids), eq(veilleMandates.status, 'current'), eq(veillePeople.prospectingOptOut, false)))
      : [];
  const best = (id: string, kind: string) => contacts.find((k) => k.companyId === id && k.kind === kind)?.normalizedValue ?? null;
  return rows.map(({ c, priority }) => ({
    siren: c.siren,
    nom: c.name,
    nomCommercial: c.commercialName,
    naf: c.nafCode,
    activite: c.nafLabel ?? c.mainActivity,
    formeJuridique: c.legalFormCode,
    dateCreation: c.creationDate,
    etat: c.adminStatus,
    siret: c.headSiret,
    adresse: c.address,
    codePostal: c.postalCode,
    commune: c.city,
    departement: c.department,
    telephone: (() => {
      const p = best(c.id, 'phone');
      return p ? formatPhoneFr(p) : null;
    })(),
    email: best(c.id, 'email'),
    site: best(c.id, 'website'),
    score: c.score,
    priorite: priority,
    qualification: c.qualificationStatus,
    enrichissement: c.enrichmentStatus,
    opposition: c.prospectingOptOut ? c.optOutReason ?? 'oui' : 'non',
    sources: c.sources.join(', '),
    detecteeLe: d(c.firstDetectedAt),
    dirigeants: withOfficers
      ? officers
          .filter((o) => o.companyId === c.id)
          .map((o) => `${o.denomination ?? [o.firstNames, o.lastName].filter(Boolean).join(' ')}${o.role ? ` (${o.role})` : ''}`)
          .join(' ; ')
      : null,
  }));
}

async function opportunityRows(sp: Record<string, string | string[] | undefined>): Promise<Row[]> {
  const where = and(opportunityWhere(parseOpportunityFilters(sp)), not(sql`coalesce(${veilleCompanies.optOutReason}, '') like ${RESTRICTED}`));
  const rows = await db
    .select({ o: veilleOpportunities, c: veilleCompanies, e: veilleEvents, campaign: veilleCampaigns.name, priority: veillePriorities.label, status: veilleOpportunityStatuses.label, lead: leads.reference })
    .from(veilleOpportunities)
    .innerJoin(veilleCompanies, eq(veilleCompanies.id, veilleOpportunities.companyId))
    .leftJoin(veilleEvents, eq(veilleEvents.id, veilleOpportunities.eventId))
    .leftJoin(veilleCampaigns, eq(veilleCampaigns.id, veilleOpportunities.campaignId))
    .leftJoin(veillePriorities, eq(veillePriorities.id, veilleOpportunities.priorityId))
    .leftJoin(veilleOpportunityStatuses, eq(veilleOpportunityStatuses.id, veilleOpportunities.statusId))
    .leftJoin(leads, eq(leads.id, veilleOpportunities.leadId))
    .where(where)
    .orderBy(desc(veilleOpportunities.createdAt))
    .limit(MAX_ROWS);
  return rows.map((r) => ({
    reference: r.o.reference,
    siren: r.c.siren,
    entreprise: r.c.name,
    evenement: r.e ? eventLabel(r.e.type) : null,
    dateEvenement: r.e?.effectiveDate ?? r.e?.publicationDate ?? null,
    campagne: r.campaign,
    score: r.o.score,
    priorite: r.priority,
    statut: r.status,
    transfert: label(TRANSFER_STATUSES, r.o.transferStatus),
    demande: r.lead,
    notes: r.o.notes,
    creeeLe: d(r.o.createdAt),
  }));
}

async function eventRows(sp: Record<string, string | string[] | undefined>): Promise<Row[]> {
  const f = { ...parseEventFilters(sp), page: 1 };
  const out: Row[] = [];
  // Réutilise le filtre de la liste, page par page.
  for (let page = 1; out.length < MAX_ROWS; page++) {
    const { rows } = await listEvents({ ...f, page });
    if (!rows.length) break;
    for (const r of rows)
      out.push({
        type: eventLabel(r.e.type),
        siren: r.siren,
        entreprise: r.company,
        dateEffet: r.e.effectiveDate,
        datePublication: r.e.publicationDate,
        detecteLe: d(r.e.detectedAt),
        source: r.e.sourceKey,
        resume: r.e.summary,
        lien: r.e.sourceUrl,
        traitement: r.e.processingStatus,
      });
    if (rows.length < 25) break;
  }
  return out;
}

export async function buildExport(entity: ExportEntity, sp: Record<string, string | string[] | undefined>, officersAllowed: boolean) {
  const defs = EXPORT_ENTITIES[entity].columns.filter((c) => !c.personal || officersAllowed);
  const wanted = (Array.isArray(sp.cols) ? sp.cols : sp.cols ? String(sp.cols).split(',') : []).filter((k) => defs.some((c) => c.key === k));
  const columns = wanted.length ? defs.filter((c) => wanted.includes(c.key)) : defs.filter((c) => !c.personal);
  const rows = entity === 'entreprises' ? await companyRows(sp, officersAllowed && columns.some((c) => c.key === 'dirigeants')) : entity === 'opportunites' ? await opportunityRows(sp) : await eventRows(sp);
  return { columns, rows: rows.map((r) => Object.fromEntries(columns.map((c) => [c.key, r[c.key] ?? null])) as Row) };
}

/** Neutralise les formules dans les tableurs (même règle que l'export des demandes). */
export function safeCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

