import { NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth/session';
import { assertVeille, getVeilleSettings } from '@/lib/veille/server';
import { buildExport, EXPORT_ENTITIES, safeCell, type ExportEntity } from '@/lib/veille/export';
import { writeXlsx } from '@/lib/veille/xlsx';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await assertVeille('veille:export');
  } catch (e) {
    return NextResponse.json({ error: e instanceof AuthError ? e.message : 'Non autorisé.' }, { status: 403 });
  }
  const url = new URL(req.url);
  const sp: Record<string, string | string[]> = {};
  for (const k of new Set(url.searchParams.keys())) {
    const v = url.searchParams.getAll(k);
    sp[k] = v.length > 1 ? v : v[0]!;
  }
  const entity = String(sp.entite ?? '') as ExportEntity;
  if (!(entity in EXPORT_ENTITIES)) return NextResponse.json({ error: 'Export inconnu.' }, { status: 400 });
  const format = String(sp.format ?? 'csv');
  const settings = await getVeilleSettings();
  const { columns, rows } = await buildExport(entity, sp, settings.compliance.officersInExports);
  const stamp = new Date().toISOString().slice(0, 10);
  const name = `veille-${entity}-${stamp}`;
  if (format === 'json') {
    return new NextResponse(JSON.stringify({ exporteLe: new Date().toISOString(), colonnes: columns, lignes: rows }, null, 2), {
      headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="${name}.json"`, 'cache-control': 'no-store' },
    });
  }
  const table = [columns.map((c) => c.label), ...rows.map((r) => columns.map((c) => safeCell(r[c.key])))];
  if (format === 'xlsx') {
    return new NextResponse(new Uint8Array(writeXlsx(table, EXPORT_ENTITIES[entity].label)), {
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': `attachment; filename="${name}.xlsx"`,
        'cache-control': 'no-store',
      },
    });
  }
  const csv = '﻿' + table.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(';')).join('\r\n');
  return new NextResponse(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}.csv"`, 'cache-control': 'no-store' } });
}
