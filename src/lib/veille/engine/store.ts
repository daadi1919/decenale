/**
 * Enregistrement d'une fiche entreprise à partir d'un enregistrement de source :
 * fusion par champ (une source ne remplace que ses propres valeurs ou un champ vide),
 * historique des modifications, dédoublonnage (SIREN, SIRET, dirigeants, coordonnées)
 * et détection d'événements à partir des changements constatés.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  veilleCompanies,
  veilleCompanyHistory,
  veilleContacts,
  veilleEstablishments,
  veilleEvents,
  veilleMandates,
  veillePeople,
  type DeclaredActivity,
  type VeilleCompany,
} from '@/lib/db/schema';
import { normalizeUrl, personKey, roleKey } from '../normalize';
import type { EventType } from '../types';
import type { CompanyFields, CompanyRecord, SourceEvent } from '../connectors/types';
import type { Ctx } from './context';

export const COMPANY_FIELDS: (keyof CompanyFields)[] = [
  'name', 'commercialName', 'enseigne', 'sigle', 'legalFormCode', 'legalFormLabel', 'capitalAmount', 'capitalCurrency',
  'nafCode', 'nafLabel', 'nafNomenclature', 'mainActivity', 'creationDate', 'registrationDate', 'activityStartDate',
  'adminStatus', 'headSiret', 'address', 'postalCode', 'city', 'cityCode', 'department', 'region', 'workforceRange',
  'isSoleProprietor', 'diffusionStatus',
];

/** Changement de champ → type d'événement. */
const CHANGE_EVENTS: Partial<Record<keyof CompanyFields, EventType>> = {
  nafCode: 'naf_change',
  mainActivity: 'main_activity_change',
  headSiret: 'head_office_transfer',
  legalFormCode: 'legal_form_change',
  name: 'name_change',
};

export interface Change {
  field: keyof CompanyFields;
  old: unknown;
  new: unknown;
}

export interface DetectedEvent extends SourceEvent {
  oldValues?: Record<string, unknown>;
}

const same = (a: unknown, b: unknown) => {
  if (a === null || a === undefined) return b === null || b === undefined;
  if (typeof a === 'string' && typeof b === 'string' && /^-?\d+(\.\d+)?$/.test(a) && /^-?\d+(\.\d+)?$/.test(b)) return Number(a) === Number(b);
  return String(a) === String(b);
};

/** Fusionne les champs d'un enregistrement avec la fiche existante (pur, testé). */
export function mergeFields(
  existing: Partial<Record<keyof CompanyFields, unknown>> | null,
  fieldSources: Record<string, string>,
  incoming: Partial<CompanyFields>,
  sourceKey: string,
) {
  const patch: Partial<Record<keyof CompanyFields, unknown>> = {};
  const changes: Change[] = [];
  const nextSources = { ...fieldSources };
  for (const f of COMPANY_FIELDS) {
    const v = incoming[f];
    if (v === undefined || v === null || v === '') continue;
    const old = existing?.[f] ?? null;
    if (same(old, v)) {
      if (!nextSources[f]) nextSources[f] = sourceKey;
      continue;
    }
    const owner = fieldSources[f];
    if (old === null || old === undefined || !owner || owner === sourceKey) {
      patch[f] = v;
      nextSources[f] = sourceKey;
      if (existing && old !== null && old !== undefined) changes.push({ field: f, old, new: v });
    }
  }
  return { patch, changes, fieldSources: nextSources };
}

/** Événements déduits des changements constatés par une même source (pur, testé). */
export function eventsFromChanges(siren: string, changes: Change[]): DetectedEvent[] {
  const out: DetectedEvent[] = [];
  for (const c of changes) {
    let type: EventType | undefined = CHANGE_EVENTS[c.field];
    if (c.field === 'adminStatus') type = c.new === 'C' && c.old === 'A' ? 'cessation' : c.new === 'A' && c.old === 'C' ? 'reactivation' : undefined;
    if (!type) continue;
    out.push({
      type,
      effectiveDate: null,
      publicationDate: null,
      sourceRef: `${siren}:${type}:${String(c.new)}`,
      summary: `${String(c.old)} → ${String(c.new)}`,
      oldValues: { [c.field]: c.old },
      newValues: { [c.field]: c.new },
    });
  }
  return out;
}

export interface StoreResult {
  company: VeilleCompany;
  isNew: boolean;
  events: DetectedEvent[];
}

export interface StoreOptions {
  sourceKey: string;
  /** Fenêtre de la collecte : une création n'est signalée que si sa date y figure. */
  windowFrom?: string;
  windowTo?: string;
}

const inWindow = (d: string | null | undefined, o: StoreOptions) =>
  Boolean(d && o.windowFrom && d >= o.windowFrom.slice(0, 10) && (!o.windowTo || d <= o.windowTo.slice(0, 10)));

export async function storeRecord(ctx: Ctx, rec: CompanyRecord, opts: StoreOptions): Promise<StoreResult> {
  const { db } = ctx;
  const now = ctx.now();
  const key = opts.sourceKey;
  const fields: Partial<CompanyFields> = { ...rec.fields };
  const principal = rec.activities?.find((a) => a.principal && a.description);
  if (principal && !fields.mainActivity) fields.mainActivity = principal.description;

  const [existing] = await db.select().from(veilleCompanies).where(eq(veilleCompanies.siren, rec.siren));
  const merged = mergeFields(existing ?? null, existing?.fieldSources ?? {}, fields, key);
  const optOut = rec.optOut ?? (rec.restricted ? { reason: 'Entreprise non diffusible (diffusionINSEE = N) : données non rediffusables' } : null);
  const activities: DeclaredActivity[] | undefined = rec.activities
    ? [...(existing?.declaredActivities ?? []).filter((a) => a.source !== key), ...rec.activities]
    : undefined;
  const syncedAt = { ...(existing?.sourceSyncedAt ?? {}), [key]: now.toISOString() };
  const patch = merged.patch as Partial<typeof veilleCompanies.$inferInsert>;

  let company: VeilleCompany;
  if (!existing) {
    [company] = (await db
      .insert(veilleCompanies)
      .values({
        siren: rec.siren,
        ...patch,
        declaredActivities: activities ?? [],
        sources: [key],
        fieldSources: merged.fieldSources,
        sourceSyncedAt: syncedAt,
        prospectingOptOut: Boolean(optOut),
        optOutReason: optOut?.reason ?? null,
        lastSyncedAt: now,
      })
      .onConflictDoUpdate({ target: veilleCompanies.siren, set: { lastSyncedAt: now } })
      .returning()) as [VeilleCompany];
  } else {
    [company] = (await db
      .update(veilleCompanies)
      .set({
        ...patch,
        ...(activities ? { declaredActivities: activities } : {}),
        sources: existing.sources.includes(key) ? existing.sources : [...existing.sources, key],
        fieldSources: merged.fieldSources,
        sourceSyncedAt: syncedAt,
        ...(optOut && !existing.prospectingOptOut ? { prospectingOptOut: true, optOutReason: optOut.reason } : {}),
        lastSyncedAt: now,
        updatedAt: now,
      })
      .where(eq(veilleCompanies.id, existing.id))
      .returning()) as [VeilleCompany];
    if (merged.changes.length) {
      await db.insert(veilleCompanyHistory).values(
        merged.changes.map((c) => ({
          companyId: company.id,
          field: c.field,
          oldValue: c.old === null ? null : String(c.old),
          newValue: String(c.new),
          sourceKey: key,
        })),
      );
    }
    if (optOut && !existing.prospectingOptOut) {
      await db.insert(veilleCompanyHistory).values({ companyId: company.id, field: 'prospectingOptOut', oldValue: 'false', newValue: 'true', sourceKey: key });
    }
  }

  const events: DetectedEvent[] = existing ? eventsFromChanges(rec.siren, merged.changes) : [];
  if (inWindow(company.creationDate, opts)) {
    events.push({ type: 'company_created', effectiveDate: company.creationDate, publicationDate: null, sourceRef: `${rec.siren}:company_created`, summary: 'Entreprise créée' });
  }

  // Établissements (SIRET = identifiant).
  if (rec.establishments?.length) {
    const sirets = rec.establishments.map((e) => e.siret);
    const known = new Set(
      (await db.select({ siret: veilleEstablishments.siret }).from(veilleEstablishments).where(inArray(veilleEstablishments.siret, sirets))).map((r) => r.siret),
    );
    for (const e of rec.establishments) {
      const values = Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined && v !== null));
      await db
        .insert(veilleEstablishments)
        .values({ ...values, siret: e.siret, siren: rec.siren, companyId: company.id, isHead: Boolean(e.isHead) })
        .onConflictDoUpdate({ target: veilleEstablishments.siret, set: { ...values, companyId: company.id, updatedAt: now } });
      if (!known.has(e.siret) && !e.isHead && inWindow(e.creationDate, opts)) {
        events.push({
          type: 'establishment_created',
          effectiveDate: e.creationDate ?? null,
          publicationDate: null,
          sourceRef: `${e.siret}:establishment_created`,
          establishmentSiret: e.siret,
          summary: [e.enseigne, e.city].filter(Boolean).join(' — ') || 'Nouvel établissement',
        });
      }
    }
  }

  // Dirigeants et mandats.
  if (rec.people) {
    const before = await db
      .select({ key: veillePeople.dedupKey, roleKey: veilleMandates.roleKey, mandateId: veilleMandates.id })
      .from(veilleMandates)
      .innerJoin(veillePeople, eq(veillePeople.id, veilleMandates.personId))
      .where(and(eq(veilleMandates.companyId, company.id), eq(veilleMandates.sourceKey, key), eq(veilleMandates.status, 'current')));
    const seen = new Set<string>();
    for (const p of rec.people) {
      if (!p.lastName && !p.denomination && !p.legalSiren) continue;
      const dk = personKey(p.lastName, p.firstNames, p.legalSiren);
      const [person] = await db
        .insert(veillePeople)
        .values({
          companyId: company.id,
          kind: p.kind,
          lastName: p.lastName ?? null,
          firstNames: p.firstNames ?? null,
          denomination: p.denomination ?? null,
          legalSiren: p.legalSiren ?? null,
          dedupKey: dk,
          sources: [key],
          prospectingOptOut: Boolean(p.optOut),
        })
        .onConflictDoUpdate({
          target: [veillePeople.companyId, veillePeople.dedupKey],
          set: {
            sources: sql`(select array(select distinct unnest(${veillePeople.sources} || array[${key}]::text[])))`,
            ...(p.optOut ? { prospectingOptOut: true } : {}),
            updatedAt: now,
          },
        })
        .returning({ id: veillePeople.id });
      const rk = roleKey(p.roleCode, p.role);
      seen.add(`${dk}|${rk}`);
      await db
        .insert(veilleMandates)
        .values({ personId: person!.id, companyId: company.id, role: p.role ?? null, roleCode: p.roleCode ?? null, roleKey: rk, startDate: p.startDate ?? null, status: 'current', sourceKey: key, lastSeenAt: now })
        .onConflictDoUpdate({
          target: [veilleMandates.personId, veilleMandates.roleKey],
          set: { status: 'current', lastSeenAt: now, ...(p.role ? { role: p.role } : {}), ...(p.startDate ? { startDate: p.startDate } : {}), updatedAt: now },
        });
    }
    const gone = before.filter((b) => !seen.has(`${b.key}|${b.roleKey}`));
    if (gone.length) {
      await db.update(veilleMandates).set({ status: 'former', updatedAt: now }).where(inArray(veilleMandates.id, gone.map((g) => g.mandateId)));
    }
    const added = [...seen].filter((s) => !before.some((b) => `${b.key}|${b.roleKey}` === s));
    if (before.length && (gone.length || added.length)) {
      events.push({
        type: 'officer_change',
        effectiveDate: null,
        publicationDate: null,
        sourceRef: `${rec.siren}:officer_change:${[...seen].sort().join(',')}`,
        summary: `${added.length} mandat(s) ajouté(s), ${gone.length} terminé(s)`,
        newValues: { added: added.length, removed: gone.length },
      });
    }
  }

  // Noms de domaine déclarés → site internet (source officielle, à confirmer par l'analyse du site).
  for (const d of rec.domains ?? []) {
    const url = normalizeUrl(d);
    if (!url) continue;
    await db
      .insert(veilleContacts)
      .values({ companyId: company.id, kind: 'website', value: d, normalizedValue: url, scope: 'company', contactLabel: 'Nom de domaine déclaré', sourceKey: key, confidence: 75 })
      .onConflictDoNothing();
  }

  events.push(...(rec.events ?? []));
  return { company, isNew: !existing, events };
}

/** Enregistre un événement (dédoublonné). Retourne l'identifiant, nouveau ou existant. */
export async function saveEvent(ctx: Ctx, companyId: string, sourceKey: string, e: DetectedEvent): Promise<{ id: string; isNew: boolean }> {
  const dedupKey = `${sourceKey}|${e.sourceRef}`;
  const [row] = await ctx.db
    .insert(veilleEvents)
    .values({
      companyId,
      establishmentSiret: e.establishmentSiret ?? null,
      type: e.type,
      effectiveDate: e.effectiveDate ?? null,
      publicationDate: e.publicationDate ?? null,
      sourceKey,
      sourceRef: e.sourceRef,
      sourceUrl: e.sourceUrl ?? null,
      dedupKey,
      oldValues: e.oldValues ?? null,
      newValues: e.newValues ?? null,
      summary: e.summary?.slice(0, 1000) ?? null,
    })
    .onConflictDoNothing({ target: veilleEvents.dedupKey })
    .returning({ id: veilleEvents.id });
  if (row) return { id: row.id, isNew: true };
  const [old] = await ctx.db.select({ id: veilleEvents.id }).from(veilleEvents).where(eq(veilleEvents.dedupKey, dedupKey));
  return { id: old!.id, isNew: false };
}
