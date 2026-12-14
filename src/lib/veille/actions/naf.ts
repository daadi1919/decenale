'use server';

import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { nafCodes, nafCorrespondences, nafNomenclatures, veilleWatchedNaf } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { normalizeNafCode, parseNafRows, readTable, type ParsedCode } from '../naf-import';
import { isPublicHost } from '../connectors/website';
import { hostnameOf } from '../normalize';
import { all, guard, refresh, str, uuid } from './common';

const MAX_BYTES = 10 * 1024 * 1024;
const KEY_RE = /^[A-Za-z0-9._-]{2,40}$/;

async function upsertNomenclature(key: string, label: string, sourceUrl: string | null) {
  const [row] = await db
    .insert(nafNomenclatures)
    .values({ key, label, sourceUrl, importedAt: new Date() })
    .onConflictDoUpdate({ target: nafNomenclatures.key, set: { label, ...(sourceUrl ? { sourceUrl } : {}), importedAt: new Date(), updatedAt: new Date() } })
    .returning({ id: nafNomenclatures.id });
  return row!.id;
}

async function upsertCodes(nomenclatureId: string, codes: ParsedCode[]) {
  const ids = new Map<string, string>();
  for (let i = 0; i < codes.length; i += 500) {
    const chunk = codes.slice(i, i + 500);
    const rows = await db
      .insert(nafCodes)
      .values(chunk.map((c) => ({ nomenclatureId, code: c.code, label: c.label, level: c.level })))
      .onConflictDoUpdate({ target: [nafCodes.nomenclatureId, nafCodes.code], set: { label: sql`excluded.label`, level: sql`excluded.level`, updatedAt: new Date() } })
      .returning({ id: nafCodes.id, code: nafCodes.code });
    rows.forEach((r) => ids.set(r.code, r.id));
  }
  return ids;
}

/** Import d'une nomenclature ou d'une table de correspondance (fichier ou URL officielle). */
export async function importNafAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('veille:naf');
  if ('error' in g) return g.error;
  let name = '';
  let buf: Buffer;
  const url = str(fd, 'url');
  const file = fd.get('file');
  try {
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_BYTES) return { ok: false, message: 'Fichier trop volumineux (10 Mo au maximum).' };
      name = file.name;
      buf = Buffer.from(await file.arrayBuffer());
    } else if (url) {
      if (!/^https:\/\//i.test(url)) return { ok: false, message: 'L’URL doit commencer par https://.' };
      const host = hostnameOf(url);
      if (!host || !(await isPublicHost(host))) return { ok: false, message: 'Adresse non autorisée.' };
      const res = await fetch(url, { signal: AbortSignal.timeout(30000), cache: 'no-store' });
      if (!res.ok) return { ok: false, message: `Téléchargement impossible (HTTP ${res.status}).` };
      const ab = await res.arrayBuffer();
      if (ab.byteLength > MAX_BYTES) return { ok: false, message: 'Fichier trop volumineux (10 Mo au maximum).' };
      name = new URL(url).pathname.split('/').pop() ?? 'fichier';
      buf = Buffer.from(ab);
    } else return { ok: false, message: 'Choisissez un fichier ou indiquez l’URL du fichier officiel.' };

    const parsed = parseNafRows(readTable(name, buf));
    if (parsed.kind === 'codes') {
      const key = str(fd, 'key');
      const label = str(fd, 'label') || key;
      if (!KEY_RE.test(key)) return { ok: false, message: 'Identifiant de nomenclature invalide (lettres, chiffres, point, tiret).' };
      const id = await upsertNomenclature(key, label, url || null);
      await upsertCodes(id, parsed.codes);
      refresh('/admin/veille/naf');
      return { ok: true, message: `${parsed.codes.length} code(s) importé(s) dans « ${label} ».` };
    }
    const fromKey = str(fd, 'fromKey');
    const toKey = str(fd, 'toKey');
    if (!KEY_RE.test(fromKey) || !KEY_RE.test(toKey) || fromKey === toKey) {
      return { ok: false, message: 'Table de correspondance détectée : indiquez les identifiants des deux nomenclatures.' };
    }
    const fromId = await upsertNomenclature(fromKey, str(fd, 'fromLabel') || parsed.fromHeader.replace(/\s+/g, ' '), url || null);
    const toId = await upsertNomenclature(toKey, str(fd, 'toLabel') || parsed.toHeader.replace(/\s+/g, ' '), url || null);
    const fromIds = await upsertCodes(fromId, parsed.fromCodes);
    const toIds = await upsertCodes(toId, parsed.toCodes);
    const links = parsed.links
      .map((l) => ({ fromCodeId: fromIds.get(l.from)!, toCodeId: toIds.get(l.to)!, kind: l.kind }))
      .filter((l) => l.fromCodeId && l.toCodeId);
    for (let i = 0; i < links.length; i += 500) {
      await db.insert(nafCorrespondences).values(links.slice(i, i + 500)).onConflictDoUpdate({ target: [nafCorrespondences.fromCodeId, nafCorrespondences.toCodeId], set: { kind: sql`excluded.kind` } });
    }
    refresh('/admin/veille/naf');
    return { ok: true, message: `${parsed.fromCodes.length} + ${parsed.toCodes.length} codes et ${links.length} correspondances importés.` };
  } catch (err) {
    return { ok: false, message: `Import impossible : ${(err as Error).message}` };
  }
}

/** Ajoute des codes à la liste des codes surveillés (saisie libre, résolue dans une nomenclature). */
export async function watchNafAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('veille:naf');
  if ('error' in g) return g.error;
  const nomenclatureId = str(fd, 'nomenclatureId');
  if (!uuid.safeParse(nomenclatureId).success) return { ok: false, message: 'Choisissez une nomenclature.' };
  const ids = all(fd, 'codeId').filter((x) => uuid.safeParse(x).success);
  const typed = str(fd, 'codes')
    .split(/[\s,;]+/)
    .map(normalizeNafCode)
    .filter((c): c is string => Boolean(c));
  const found = typed.length
    ? await db.select({ id: nafCodes.id, code: nafCodes.code }).from(nafCodes).where(and(eq(nafCodes.nomenclatureId, nomenclatureId), inArray(nafCodes.code, typed)))
    : [];
  const missing = typed.filter((t) => !found.some((f) => f.code === t));
  const all_ = [...new Set([...ids, ...found.map((f) => f.id)])];
  if (!all_.length) return { ok: false, message: missing.length ? `Codes absents de la nomenclature : ${missing.join(', ')}` : 'Aucun code sélectionné.' };
  await db.insert(veilleWatchedNaf).values(all_.map((nafCodeId) => ({ nafCodeId }))).onConflictDoNothing();
  refresh('/admin/veille/naf');
  return { ok: true, message: `${all_.length} code(s) surveillé(s).${missing.length ? ` Introuvables : ${missing.join(', ')}.` : ''}` };
}

export async function toggleWatchedAction(id: string, active: boolean): Promise<ActionResult> {
  const g = await guard('veille:naf');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  await db.update(veilleWatchedNaf).set({ active }).where(eq(veilleWatchedNaf.id, id));
  refresh('/admin/veille/naf');
  return { ok: true };
}

export async function unwatchAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:naf');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  await db.delete(veilleWatchedNaf).where(eq(veilleWatchedNaf.id, id));
  refresh('/admin/veille/naf');
  return { ok: true, message: 'Code retiré de la surveillance.' };
}

export async function deleteNomenclatureAction(id: string): Promise<ActionResult> {
  const g = await guard('veille:naf');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  await db.delete(nafNomenclatures).where(eq(nafNomenclatures.id, id));
  refresh('/admin/veille/naf');
  return { ok: true, message: 'Nomenclature supprimée (ses codes ont été retirés des groupes et campagnes).' };
}
