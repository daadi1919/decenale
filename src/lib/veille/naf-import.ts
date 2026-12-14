/**
 * Analyse des fichiers de nomenclature importés depuis le back-office (CSV ou XLSX) :
 * - liste de codes (colonnes code + libellé détectées automatiquement) ;
 * - table de correspondance INSEE « NAF rév. 2 → NAF 2025 » (deux nomenclatures + liens).
 * Aucun code n'est fourni par le module : tout provient du fichier choisi par l'utilisateur.
 */
import { readXlsx } from './xlsx';

export interface ParsedCode {
  code: string;
  label: string;
  level: string | null;
}
export interface ParsedCorrespondence {
  from: string;
  to: string;
  kind: string | null;
}
export type ParsedNaf =
  | { kind: 'codes'; codes: ParsedCode[] }
  | { kind: 'correspondence'; fromCodes: ParsedCode[]; toCodes: ParsedCode[]; links: ParsedCorrespondence[]; fromHeader: string; toHeader: string };

export function nafLevel(code: string): string | null {
  if (/^[A-Z]$/.test(code)) return 'section';
  if (/^\d{2}$/.test(code)) return 'division';
  if (/^\d{2}\.\d$/.test(code)) return 'groupe';
  if (/^\d{2}\.\d{2}$/.test(code)) return 'classe';
  if (/^\d{2}\.\d{2}[A-Z]$/.test(code)) return 'sous-classe';
  return null;
}

/** Normalise un code saisi (« 4321A » → « 43.21A »), sans inventer de code. */
export function normalizeNafCode(raw: string): string | null {
  const s = raw.trim().toUpperCase().replace(/\s/g, '');
  if (!s) return null;
  if (/^[A-Z]$/.test(s)) return s;
  const m = /^(\d{2})\.?(\d{1,2})?([A-Z])?$/.exec(s);
  if (!m) return null;
  if (!m[2]) return m[3] ? null : m[1]!;
  return `${m[1]}.${m[2]}${m[3] ?? ''}`;
}

export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, '');
  const first = clean.split(/\r?\n/, 1)[0] ?? '';
  const sep = [';', '\t', ','].map((s) => ({ s, n: first.split(s).length })).sort((a, b) => b.n - a.n)[0]!.s;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c));
}

export function readTable(name: string, buf: Buffer): string[][] {
  if (/\.xlsx$/i.test(name) || buf.subarray(0, 2).toString('latin1') === 'PK') return readXlsx(buf);
  if (/\.xls$/i.test(name)) throw new Error('Format XLS (Excel 97) non pris en charge : enregistrez le fichier en XLSX ou CSV.');
  const utf8 = buf.toString('utf8');
  return parseCsv(utf8.includes('�') ? buf.toString('latin1') : utf8);
}

export function parseNafRows(rows: string[][]): ParsedNaf {
  const headerIdx = rows.findIndex((r) => r.some((c) => /NAF\s*2025/i.test(c)) && r.some((c) => /r[ée]v\.?\s*2/i.test(c)));
  if (headerIdx >= 0) {
    // Format de la table de correspondance INSEE : code rév. 2 | libellé | … | code NAF 2025 | libellé | type.
    const header = rows[headerIdx]!;
    const sample = rows.slice(headerIdx + 1, headerIdx + 30);
    const isCodeCol = (i: number) => sample.filter((r) => normalizeNafCode(r[i] ?? '') && nafLevel(normalizeNafCode(r[i] ?? '')!)).length >= sample.length * 0.6;
    const cols = header.map((_, i) => i).filter(isCodeCol);
    if (cols.length < 2) throw new Error('Table de correspondance non reconnue : colonnes de codes introuvables.');
    const [a, b] = cols as [number, number];
    const typeCol = header.findIndex((h) => /type/i.test(h));
    const fromCodes = new Map<string, ParsedCode>();
    const toCodes = new Map<string, ParsedCode>();
    const links: ParsedCorrespondence[] = [];
    for (const r of rows.slice(headerIdx + 1)) {
      const f = normalizeNafCode(r[a] ?? '');
      const t = normalizeNafCode(r[b] ?? '');
      if (!f || !t) continue;
      fromCodes.set(f, { code: f, label: r[a + 1] ?? '', level: nafLevel(f) });
      toCodes.set(t, { code: t, label: r[b + 1] ?? '', level: nafLevel(t) });
      links.push({ from: f, to: t, kind: typeCol >= 0 ? r[typeCol] || null : null });
    }
    return { kind: 'correspondence', fromCodes: [...fromCodes.values()], toCodes: [...toCodes.values()], links, fromHeader: header[a] ?? '', toHeader: header[b] ?? '' };
  }
  // Liste simple : première colonne contenant majoritairement des codes, libellé = colonne suivante non vide.
  const width = Math.max(...rows.map((r) => r.length));
  let codeCol = -1;
  for (let i = 0; i < width && codeCol < 0; i++) {
    const vals = rows.map((r) => r[i] ?? '').filter(Boolean);
    if (vals.filter((v) => normalizeNafCode(v)).length >= vals.length * 0.6 && vals.length) codeCol = i;
  }
  if (codeCol < 0) throw new Error('Aucune colonne de codes NAF reconnue dans le fichier.');
  const codes = new Map<string, ParsedCode>();
  for (const r of rows) {
    const code = normalizeNafCode(r[codeCol] ?? '');
    if (!code) continue;
    const label = r.slice(codeCol + 1).find((c) => c && !normalizeNafCode(c)) ?? '';
    codes.set(code, { code, label, level: nafLevel(code) });
  }
  return { kind: 'codes', codes: [...codes.values()] };
}
