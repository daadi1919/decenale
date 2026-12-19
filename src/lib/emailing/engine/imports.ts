/**
 * Importation de contacts : contrôle (adresses, doublons, exclusions) puis exécution.
 * Règles :
 * - une adresse présente dans la liste d'exclusion, ou un contact désinscrit / rejeté / plaignant,
 *   n'est jamais créé ni réactivé (compté « exclu ») ;
 * - doublon (même adresse, ou même SIRET pour une ligne sans adresse) : ignorer, compléter les
 *   champs vides ou mettre à jour, au choix de l'administrateur ; l'opposition n'est jamais levée ;
 * - aucun import ne déclenche d'envoi.
 */
import { eq, inArray, isNull, and } from 'drizzle-orm';
import { leads, mailContacts, mailListMembers, veilleCompanies } from '@/lib/db/schema';
import { LOCKED_CONTACT_STATUSES, type ConsentStatus } from '../config';
import { mapRow, mergeDraft, type ContactDraft, type MappedRow } from '../mapping';
import { chunk, type Db, type Exec } from './db';
import { suppressedSet } from './suppress';

export interface ImportOptions {
  duplicateMode: 'ignore' | 'fill' | 'update';
  listId: string | null;
  source: string;
  consentStatus: ConsentStatus;
  consentProof: string;
  collectedAt: string | null;
  includeWithoutEmail: boolean;
}

export interface ImportReport {
  analysed: number;
  added: number;
  updated: number;
  duplicates: number;
  duplicatesInFile: number;
  invalid: number;
  withoutEmail: number;
  excluded: number;
  errors: number;
  addedToList: number;
  issues: { line: number; reason: string; value?: string }[];
}

export interface ImportCheck {
  rows: MappedRow[];
  analysed: number;
  valid: number;
  invalid: number;
  missing: number;
  duplicatesInFile: number;
  existing: number;
  excluded: number;
}

export function mapAll(raw: string[][], headerRow: number, mapping: Record<string, string>): MappedRow[] {
  return raw
    .slice(headerRow + 1)
    .map((r, i) => mapRow(r, mapping, headerRow + i + 2))
    .filter((r) => !r.empty);
}

async function existingByEmail(db: Exec, emails: string[]) {
  const map = new Map<string, typeof mailContacts.$inferSelect>();
  for (const part of chunk([...new Set(emails)], 1000)) (await db.select().from(mailContacts).where(inArray(mailContacts.emailNormalized, part))).forEach((c) => map.set(c.emailNormalized!, c));
  return map;
}

async function existingBySiret(db: Exec, sirets: string[]) {
  const map = new Map<string, typeof mailContacts.$inferSelect>();
  for (const part of chunk([...new Set(sirets)], 1000)) (await db.select().from(mailContacts).where(and(inArray(mailContacts.siret, part), isNull(mailContacts.emailNormalized)))).forEach((c) => map.set(c.siret!, c));
  return map;
}

/** Contrôle sans écriture (étapes de prévisualisation, validation des adresses et doublons). */
export async function checkImport(db: Exec, raw: string[][], headerRow: number, mapping: Record<string, string>): Promise<ImportCheck> {
  const rows = mapAll(raw, headerRow, mapping);
  const emails = rows.filter((r) => r.emailState === 'valid').map((r) => r.draft.emailNormalized!);
  const existing = await existingByEmail(db, emails);
  const sup = await suppressedSet(db, emails);
  const seen = new Set<string>();
  let dup = 0;
  let ex = 0;
  let excluded = 0;
  for (const r of rows) {
    if (r.emailState !== 'valid') continue;
    const e = r.draft.emailNormalized!;
    if (seen.has(e)) {
      dup++;
      continue;
    }
    seen.add(e);
    const c = existing.get(e);
    if (sup.has(e) || (c && LOCKED_CONTACT_STATUSES.includes(c.status))) excluded++;
    else if (c) ex++;
  }
  return {
    rows,
    analysed: rows.length,
    valid: rows.filter((r) => r.emailState === 'valid').length,
    invalid: rows.filter((r) => r.emailState === 'invalid').length,
    missing: rows.filter((r) => r.emailState === 'missing').length,
    duplicatesInFile: dup,
    existing: ex,
    excluded,
  };
}

function toInsert(d: ContactDraft, o: ImportOptions, importId: string) {
  const consent = d.consentStatus ?? o.consentStatus;
  return {
    civility: d.civility ?? null,
    lastName: d.lastName ?? null,
    firstName: d.firstName ?? null,
    companyName: d.companyName ?? null,
    commercialName: d.commercialName ?? null,
    jobTitle: d.jobTitle ?? null,
    email: d.email ?? null,
    emailNormalized: d.emailNormalized ?? null,
    phone: d.phone ?? null,
    siren: d.siren ?? null,
    siret: d.siret ?? null,
    nafCode: d.nafCode ?? null,
    activity: d.activity ?? null,
    address: d.address ?? null,
    postalCode: d.postalCode ?? null,
    city: d.city ?? null,
    department: d.department ?? null,
    website: d.website ?? null,
    source: d.source || o.source || null,
    collectedAt: d.collectedAt ?? o.collectedAt,
    consentStatus: consent,
    consentProof: d.consentProof || (consent === 'opt_in' ? o.consentProof : '') || null,
    consentAt: consent === 'opt_in' ? new Date() : null,
    tags: d.tags ?? [],
    notes: d.notes ?? '',
    customFields: d.customFields ?? {},
    importId,
  };
}

/** Rattachement fiable aux fiches existantes : même SIREN (veille), même adresse e-mail (demandes). */
export async function linkContacts(db: Exec, contactIds: string[]): Promise<void> {
  for (const part of chunk(contactIds, 500)) {
    const rows = await db.select({ id: mailContacts.id, siren: mailContacts.siren, email: mailContacts.emailNormalized, v: mailContacts.veilleCompanyId, l: mailContacts.leadId }).from(mailContacts).where(inArray(mailContacts.id, part));
    const sirens = [...new Set(rows.filter((r) => !r.v && r.siren).map((r) => r.siren!))];
    const emails = [...new Set(rows.filter((r) => !r.l && r.email).map((r) => r.email!))];
    const vc = sirens.length ? await db.select({ id: veilleCompanies.id, siren: veilleCompanies.siren }).from(veilleCompanies).where(inArray(veilleCompanies.siren, sirens)) : [];
    const ld = emails.length ? await db.select({ id: leads.id, email: leads.email }).from(leads).where(inArray(leads.email, emails)) : [];
    for (const r of rows) {
      const v = !r.v && r.siren ? vc.find((x) => x.siren === r.siren)?.id : undefined;
      const l = !r.l && r.email ? ld.find((x) => x.email?.toLowerCase() === r.email)?.id : undefined;
      if (v || l) await db.update(mailContacts).set({ ...(v ? { veilleCompanyId: v } : {}), ...(l ? { leadId: l } : {}) }).where(eq(mailContacts.id, r.id));
    }
  }
}

export async function executeImport(db: Db, opts: { importId: string; raw: string[][]; headerRow: number; mapping: Record<string, string>; options: ImportOptions }): Promise<ImportReport> {
  const o = opts.options;
  const report: ImportReport = { analysed: 0, added: 0, updated: 0, duplicates: 0, duplicatesInFile: 0, invalid: 0, withoutEmail: 0, excluded: 0, errors: 0, addedToList: 0, issues: [] };
  const issue = (line: number, reason: string, value?: string) => {
    if (report.issues.length < 300) report.issues.push({ line, reason, ...(value ? { value: value.slice(0, 120) } : {}) });
  };
  const rows = mapAll(opts.raw, opts.headerRow, opts.mapping);
  report.analysed = rows.length;
  const emails = rows.filter((r) => r.emailState === 'valid').map((r) => r.draft.emailNormalized!);
  const byEmail = await existingByEmail(db, emails);
  const bySiret = await existingBySiret(db, rows.filter((r) => r.emailState === 'missing' && r.draft.siret).map((r) => r.draft.siret!));
  const sup = await suppressedSet(db, emails);
  const seen = new Set<string>();
  const touched: string[] = [];
  const toCreate: { line: number; values: ReturnType<typeof toInsert> }[] = [];
  for (const r of rows) {
    try {
      if (r.emailState === 'invalid') {
        report.invalid++;
        issue(r.line, 'Adresse e-mail invalide', r.draft.email);
        continue;
      }
      if (r.emailState === 'missing') {
        report.withoutEmail++;
        if (!o.includeWithoutEmail) {
          issue(r.line, 'Ligne sans adresse e-mail ignorée');
          continue;
        }
      }
      const key = r.draft.emailNormalized ?? (r.draft.siret ? `siret:${r.draft.siret}` : null);
      if (key && seen.has(key)) {
        report.duplicatesInFile++;
        report.duplicates++;
        issue(r.line, 'Doublon dans le fichier', r.draft.email ?? r.draft.siret);
        continue;
      }
      if (key) seen.add(key);
      const existing = r.draft.emailNormalized ? byEmail.get(r.draft.emailNormalized) : r.draft.siret ? bySiret.get(r.draft.siret) : undefined;
      if ((r.draft.emailNormalized && sup.has(r.draft.emailNormalized)) || (existing && LOCKED_CONTACT_STATUSES.includes(existing.status))) {
        // Jamais de réactivation d'un contact désinscrit ou exclu.
        report.excluded++;
        issue(r.line, 'Adresse exclue (désinscription, rejet ou opposition) : ignorée', r.draft.email);
        continue;
      }
      if (existing) {
        report.duplicates++;
        touched.push(existing.id);
        if (o.duplicateMode === 'ignore') continue;
        const changes = mergeDraft(existing as unknown as Record<string, unknown>, r.draft, o.duplicateMode);
        const fileConsent = r.draft.consentStatus ?? (o.consentStatus !== 'unknown' ? o.consentStatus : undefined);
        // Le consentement ne remplace jamais une opposition ; il ne complète qu'une valeur inconnue (ou en mise à jour).
        if (fileConsent && existing.consentStatus !== 'refused' && (existing.consentStatus === 'unknown' || o.duplicateMode === 'update') && fileConsent !== existing.consentStatus) {
          changes.consentStatus = fileConsent;
          changes.consentProof = r.draft.consentProof || o.consentProof || existing.consentProof;
          if (fileConsent === 'opt_in') changes.consentAt = new Date();
        }
        if (Object.keys(changes).length) {
          await db.update(mailContacts).set({ ...changes, updatedAt: new Date() }).where(eq(mailContacts.id, existing.id));
          report.updated++;
          report.duplicates--;
        }
        continue;
      }
      toCreate.push({ line: r.line, values: toInsert(r.draft, o, opts.importId) });
    } catch (err) {
      report.errors++;
      issue(r.line, `Erreur : ${(err as Error).message.slice(0, 120)}`);
    }
  }
  for (const part of chunk(toCreate, 500)) {
    try {
      const ids = await db.insert(mailContacts).values(part.map((p) => p.values)).onConflictDoNothing().returning({ id: mailContacts.id });
      report.added += ids.length;
      touched.push(...ids.map((x) => x.id));
      // Conflit d'unicité (contact créé entre-temps) : compté comme doublon.
      report.duplicates += part.length - ids.length;
    } catch (err) {
      for (const p of part) {
        try {
          const [x] = await db.insert(mailContacts).values(p.values).onConflictDoNothing().returning({ id: mailContacts.id });
          if (x) {
            report.added++;
            touched.push(x.id);
          } else report.duplicates++;
        } catch (e) {
          report.errors++;
          issue(p.line, `Erreur : ${(e as Error).message.slice(0, 120)}`);
        }
      }
      void err;
    }
  }
  if (o.listId && touched.length) {
    for (const part of chunk([...new Set(touched)], 500)) {
      const added = await db
        .insert(mailListMembers)
        .values(part.map((contactId) => ({ listId: o.listId!, contactId })))
        .onConflictDoNothing()
        .returning({ id: mailListMembers.contactId });
      report.addedToList += added.length;
    }
  }
  await linkContacts(db, touched);
  return report;
}
