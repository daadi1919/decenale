'use server';

import { redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { mailCustomFields, mailImports, mailLists } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { CONSENT_VALUES, type ConsentStatus } from '../config';
import { autoMap, detectHeaderRow } from '../mapping';
import { parseSpreadsheet } from '../spreadsheet';
import { executeImport, type ImportOptions } from '../engine/imports';
import { mailAuditLog } from '../server';
import { bool, errMessage, guard, refresh, str, uuid } from './common';

const MAX_BYTES = 3.5 * 1024 * 1024;

async function load(id: string) {
  if (!uuid.safeParse(id).success) return null;
  const [row] = await db.select().from(mailImports).where(eq(mailImports.id, id));
  return row ?? null;
}

/** Étape 1 : téléversement. Le fichier est lu côté serveur ; rien n'est importé à ce stade. */
export async function uploadImportAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:contacts');
  if ('error' in g) return g.error;
  const file = fd.get('file');
  if (!(file instanceof File) || !file.size) return { ok: false, message: 'Choisissez un fichier CSV, XLS ou XLSX.' };
  if (file.size > MAX_BYTES) return { ok: false, message: 'Fichier trop volumineux (3,5 Mo au maximum). Découpez-le ou enregistrez-le en CSV.' };
  if (!/\.(csv|txt|tsv|xls|xlsx)$/i.test(file.name)) return { ok: false, message: 'Format non pris en charge : CSV, XLS ou XLSX uniquement.' };
  let id: string;
  try {
    const parsed = parseSpreadsheet(Buffer.from(await file.arrayBuffer()), file.name);
    const sheets = parsed.sheets.filter((s) => s.rows.length);
    if (!sheets.length) return { ok: false, message: 'Le fichier ne contient aucune donnée lisible.' };
    const raw = Object.fromEntries(sheets.map((s) => [s.name, s.rows]));
    const first = sheets[0]!;
    const headerRow = detectHeaderRow(first.rows);
    const custom = await db.select({ key: mailCustomFields.key, label: mailCustomFields.label }).from(mailCustomFields);
    const mapping = autoMap(first.rows[headerRow] ?? [], first.rows.slice(headerRow + 1, headerRow + 51), custom);
    const [row] = await db
      .insert(mailImports)
      .values({ filename: file.name.slice(0, 200), format: parsed.format, encoding: parsed.encoding, delimiter: parsed.delimiter, sheets: sheets.map((s) => s.name), sheet: first.name, raw, headerRow, mapping, status: 'draft', createdById: g.user.id })
      .returning({ id: mailImports.id });
    id = row!.id;
  } catch (err) {
    return { ok: false, message: `Lecture impossible : ${errMessage(err)}` };
  }
  redirect(`/admin/emailing/importations/${id}`);
}

/** Étapes 2 et 3 : feuille, ligne d'en-têtes (la correspondance automatique est recalculée). */
export async function setImportStructureAction(id: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:contacts');
  if ('error' in g) return g.error;
  const imp = await load(id);
  if (!imp || imp.status !== 'draft' || !imp.raw) return { ok: false, message: 'Import introuvable ou déjà traité.' };
  const sheet = str(fd, 'sheet') || imp.sheet || imp.sheets[0]!;
  const rows = imp.raw[sheet];
  if (!rows) return { ok: false, message: 'Feuille introuvable.' };
  const mode = str(fd, 'headerMode');
  const headerRow = mode === 'none' ? -1 : mode === 'auto' || sheet !== imp.sheet ? detectHeaderRow(rows) : Math.max(0, Math.min(rows.length - 1, Number(str(fd, 'headerRow') || 1) - 1));
  const custom = await db.select({ key: mailCustomFields.key, label: mailCustomFields.label }).from(mailCustomFields);
  const headers = headerRow >= 0 ? rows[headerRow]! : (rows[0] ?? []).map((_, i) => `Colonne ${i + 1}`);
  const mapping = autoMap(headers, rows.slice(headerRow + 1, headerRow + 51), custom);
  await db.update(mailImports).set({ sheet, headerRow, mapping, updatedAt: new Date() }).where(eq(mailImports.id, id));
  refresh(`/admin/emailing/importations/${id}`);
  return { ok: true, message: 'Structure enregistrée, correspondance automatique recalculée.' };
}

/** Étapes 4 et 5 : correspondance (automatique puis corrigée à la main). */
export async function setImportMappingAction(id: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:contacts');
  if ('error' in g) return g.error;
  const imp = await load(id);
  if (!imp || imp.status !== 'draft' || !imp.raw) return { ok: false, message: 'Import introuvable ou déjà traité.' };
  const mapping: Record<string, string> = {};
  const used = new Map<string, number>();
  for (const [k, v] of fd.entries()) {
    const m = /^col_(\d+)$/.exec(k);
    if (!m || typeof v !== 'string' || !v) continue;
    mapping[m[1]!] = v;
    used.set(v, (used.get(v) ?? 0) + 1);
  }
  const dup = [...used].filter(([f, n]) => n > 1 && f !== 'tags' && f !== 'notes').map(([f]) => f);
  if (dup.length) return { ok: false, message: `Un même champ est associé à plusieurs colonnes : ${dup.join(', ')}.` };
  if (!Object.values(mapping).includes('email')) return { ok: false, message: 'Associez une colonne à l’adresse e-mail (indispensable pour une campagne).' };
  await db.update(mailImports).set({ mapping, updatedAt: new Date() }).where(eq(mailImports.id, id));
  refresh(`/admin/emailing/importations/${id}`);
  return { ok: true, message: 'Correspondance enregistrée.' };
}

/** Étapes 8 à 10 : options (doublons, liste, consentement) puis exécution. */
export async function runImportAction(id: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:contacts');
  if ('error' in g) return g.error;
  const imp = await load(id);
  if (!imp || imp.status !== 'draft' || !imp.raw) return { ok: false, message: 'Import introuvable ou déjà traité.' };
  if (!bool(fd, 'confirm')) return { ok: false, message: 'Cochez la confirmation pour lancer l’importation.' };
  const mode = str(fd, 'duplicateMode');
  if (mode !== 'ignore' && mode !== 'fill' && mode !== 'update') return { ok: false, message: 'Choisissez le traitement des doublons.' };
  const consent = (CONSENT_VALUES as string[]).includes(str(fd, 'consentStatus')) ? (str(fd, 'consentStatus') as ConsentStatus) : 'unknown';
  if (consent === 'opt_in' && str(fd, 'consentProof').length < 5) return { ok: false, message: 'Indiquez le justificatif du consentement (source, date, formulaire…).' };
  let listId: string | null = null;
  const newList = str(fd, 'newList');
  try {
    if (newList) listId = (await db.insert(mailLists).values({ name: newList.slice(0, 150) }).returning({ id: mailLists.id }))[0]!.id;
    else if (uuid.safeParse(str(fd, 'listId')).success) {
      const [l] = await db.select().from(mailLists).where(eq(mailLists.id, str(fd, 'listId')));
      if (!l || l.kind !== 'manual') return { ok: false, message: 'Choisissez une liste manuelle.' };
      listId = l.id;
    }
  } catch (err) {
    return { ok: false, message: /unique|duplicate/i.test((err as Error).message) ? 'Une liste porte déjà ce nom.' : errMessage(err) };
  }
  const options: ImportOptions = {
    duplicateMode: mode,
    listId,
    source: str(fd, 'source').slice(0, 200) || `Import ${imp.filename}`,
    consentStatus: consent,
    consentProof: str(fd, 'consentProof').slice(0, 1000),
    collectedAt: /^\d{4}-\d{2}-\d{2}$/.test(str(fd, 'collectedAt')) ? str(fd, 'collectedAt') : null,
    includeWithoutEmail: bool(fd, 'includeWithoutEmail'),
  };
  const [locked] = await db.update(mailImports).set({ status: 'running', options: options as unknown as Record<string, unknown>, updatedAt: new Date() }).where(eq(mailImports.id, id)).returning({ id: mailImports.id });
  if (!locked) return { ok: false, message: 'Import déjà en cours.' };
  try {
    const report = await executeImport(db, { importId: id, raw: imp.raw[imp.sheet ?? imp.sheets[0]!] ?? [], headerRow: imp.headerRow, mapping: imp.mapping, options });
    // Les données brutes du fichier sont effacées une fois l'import terminé (seul le rapport reste).
    await db.update(mailImports).set({ status: 'done', report: report as unknown as Record<string, unknown>, raw: null, completedAt: new Date(), updatedAt: new Date() }).where(eq(mailImports.id, id));
    await mailAuditLog('imports.run', g.user.id, id, { added: report.added, updated: report.updated, excluded: report.excluded });
  } catch (err) {
    await db.update(mailImports).set({ status: 'draft', updatedAt: new Date() }).where(eq(mailImports.id, id));
    return { ok: false, message: `Import interrompu : ${errMessage(err)}` };
  }
  refresh('/admin/emailing/importations', `/admin/emailing/importations/${id}`, '/admin/emailing/contacts');
  return { ok: true, message: 'Importation terminée. Aucun e-mail n’a été envoyé.' };
}

export async function cancelImportAction(id: string): Promise<ActionResult> {
  const g = await guard('mail:contacts');
  if ('error' in g) return g.error;
  const imp = await load(id);
  if (!imp) return { ok: false, message: 'Import introuvable.' };
  if (imp.status === 'running') return { ok: false, message: 'Import en cours.' };
  if (imp.status === 'draft') await db.delete(mailImports).where(eq(mailImports.id, id));
  else await db.update(mailImports).set({ raw: null }).where(eq(mailImports.id, id));
  refresh('/admin/emailing/importations');
  return { ok: true, message: imp.status === 'draft' ? 'Import abandonné : le fichier a été effacé.' : 'Données brutes effacées.' };
}
