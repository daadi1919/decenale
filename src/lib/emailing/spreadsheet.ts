/**
 * Lecture des fichiers d'import sans dépendance externe : CSV (encodage et séparateur détectés),
 * XLSX (toutes les feuilles), XLS binaire Excel 97-2003 (BIFF8 dans un conteneur OLE/CFB) et
 * « faux XLS » exportés en HTML par certains logiciels. Écriture XLSX multi-feuilles pour les exports.
 * Aucune formule n'est évaluée : seules les valeurs enregistrées sont lues.
 */
import { crc32, deflateRawSync } from 'node:zlib';
import { readXlsx, unzip } from '@/lib/veille/xlsx';

export const MAX_ROWS = 50_000;
export const MAX_COLS = 200;

export interface Sheet {
  name: string;
  rows: string[][];
}
export interface ParsedFile {
  format: 'csv' | 'xlsx' | 'xls' | 'html';
  encoding?: string;
  delimiter?: string;
  sheets: Sheet[];
}

const clean = (rows: string[][]): string[][] => {
  const out = rows.slice(0, MAX_ROWS).map((r) => r.slice(0, MAX_COLS).map((c) => (c ?? '').toString().replace(/\u0000/g, '').trim()));
  while (out.length && out[out.length - 1]!.every((c) => !c)) out.pop();
  return out;
};

/* ───────────── CSV ───────────── */

export function decodeText(buf: Buffer): { text: string; encoding: string } {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return { text: buf.subarray(3).toString('utf8'), encoding: 'utf-8' };
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(buf.subarray(2)), encoding: 'utf-16le' };
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(buf.subarray(2)), encoding: 'utf-16be' };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), encoding: 'utf-8' };
  } catch {
    // Fichiers enregistrés par Excel en « CSV (séparateur : point-virgule) » sous Windows.
    return { text: new TextDecoder('windows-1252').decode(buf), encoding: 'windows-1252' };
  }
}

/** Séparateur le plus régulier sur les premières lignes (hors guillemets). */
export function detectDelimiter(text: string): string {
  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim()).slice(0, 20);
  let best = ',';
  let bestScore = -1;
  for (const d of [';', ',', '\t', '|']) {
    const counts = lines.map((l) => {
      let n = 0;
      let q = false;
      for (const ch of l) {
        if (ch === '"') q = !q;
        else if (ch === d && !q) n++;
      }
      return n;
    });
    if (!counts.length || Math.max(...counts) === 0) continue;
    const mode = counts.sort((a, b) => counts.filter((x) => x === b).length - counts.filter((x) => x === a).length)[0]!;
    const regular = counts.filter((c) => c === mode).length;
    const score = mode > 0 ? regular * 100 + mode : -1;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

/** Analyse RFC 4180 : guillemets doublés, retours à la ligne dans les champs entre guillemets. */
export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else q = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field.trim() === '') {
      field = '';
      q = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      if (rows.length > MAX_ROWS) break;
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/* ───────────── HTML (« XLS » exportés en tableau HTML) ───────────── */

const entity = (s: string) =>
  s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/gi, '&');

export function parseHtmlTable(html: string): string[][] {
  const rows: string[][] = [];
  for (const tr of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...tr[1]!.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => entity(m[1]!.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim());
    rows.push(cells);
  }
  return rows;
}

/* ───────────── XLSX ───────────── */

export function xlsxSheetNames(buf: Buffer): string[] {
  const wb = unzip(buf).get('xl/workbook.xml')?.toString('utf8') ?? '';
  return [...wb.matchAll(/<sheet\b[^>]*name="([^"]*)"/g)].map((m) => entity(m[1]!));
}

/* ───────────── XLS (BIFF8 / OLE2) ───────────── */

const END = 0xfffffffe;

function readCfbStream(buf: Buffer, names: string[]): Buffer | null {
  if (buf.length < 512 || buf.readUInt32LE(0) !== 0xe011cfd0 || buf.readUInt32LE(4) !== 0xe11ab1a1) return null;
  const sectorSize = 1 << buf.readUInt16LE(0x1e);
  const miniSize = 1 << buf.readUInt16LE(0x20);
  const firstDir = buf.readUInt32LE(0x30);
  const cutoff = buf.readUInt32LE(0x38);
  const firstMiniFat = buf.readUInt32LE(0x3c);
  let difatSector = buf.readUInt32LE(0x44);
  const sector = (id: number) => buf.subarray((id + 1) * sectorSize, (id + 2) * sectorSize);
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const id = buf.readUInt32LE(0x4c + i * 4);
    if (id < END - 2) fatSectors.push(id);
  }
  for (let guard = 0; difatSector < END - 2 && guard < 10000; guard++) {
    const s = sector(difatSector);
    for (let i = 0; i < sectorSize / 4 - 1; i++) {
      const id = s.readUInt32LE(i * 4);
      if (id < END - 2) fatSectors.push(id);
    }
    difatSector = s.readUInt32LE(sectorSize - 4);
  }
  const fat: number[] = [];
  for (const id of fatSectors) {
    const s = sector(id);
    for (let i = 0; i < sectorSize / 4; i++) fat.push(s.readUInt32LE(i * 4));
  }
  const chain = (start: number, table: number[]) => {
    const ids: number[] = [];
    const seen = new Set<number>();
    for (let id = start; id < END - 2 && id < table.length && !seen.has(id); id = table[id]!) {
      seen.add(id);
      ids.push(id);
    }
    return ids;
  };
  const dir = Buffer.concat(chain(firstDir, fat).map(sector));
  const entries: { name: string; type: number; start: number; size: number }[] = [];
  for (let off = 0; off + 128 <= dir.length; off += 128) {
    const nameLen = dir.readUInt16LE(off + 0x40);
    const name = dir.subarray(off, off + Math.max(0, nameLen - 2)).toString('utf16le');
    entries.push({ name, type: dir[off + 0x42]!, start: dir.readUInt32LE(off + 0x74), size: dir.readUInt32LE(off + 0x78) });
  }
  const root = entries.find((e) => e.type === 5);
  const entry = entries.find((e) => e.type === 2 && names.includes(e.name));
  if (!entry) return null;
  if (entry.size >= cutoff || !root) return Buffer.concat(chain(entry.start, fat).map(sector)).subarray(0, entry.size);
  const miniFat: number[] = [];
  for (const id of chain(firstMiniFat, fat)) {
    const s = sector(id);
    for (let i = 0; i < sectorSize / 4; i++) miniFat.push(s.readUInt32LE(i * 4));
  }
  const ministream = Buffer.concat(chain(root.start, fat).map(sector));
  return Buffer.concat(chain(entry.start, miniFat).map((id) => ministream.subarray(id * miniSize, (id + 1) * miniSize))).subarray(0, entry.size);
}

function rkValue(rk: number): number {
  let v: number;
  if (rk & 0x02) v = rk >> 2;
  else {
    const b = Buffer.alloc(8);
    b.writeUInt32LE(0, 0);
    b.writeUInt32LE(rk & 0xfffffffc, 4);
    v = b.readDoubleLE(0);
  }
  return rk & 0x01 ? v / 100 : v;
}

export const formatNumber = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1e10) / 1e10));

/** Lecteur BIFF8 : chaînes partagées (avec enregistrements CONTINUE), nombres, RK, formules (valeur en cache). */
export function readXls(buf: Buffer): Sheet[] {
  const wb = readCfbStream(buf, ['Workbook', 'Book']);
  if (!wb) throw new Error('Fichier XLS illisible (conteneur Excel 97-2003 introuvable).');
  const recs: { type: number; off: number; len: number }[] = [];
  for (let p = 0; p + 4 <= wb.length; ) {
    const type = wb.readUInt16LE(p);
    const len = wb.readUInt16LE(p + 2);
    recs.push({ type, off: p + 4, len });
    p += 4 + len;
  }
  const sheetsMeta: { name: string; pos: number }[] = [];
  let sst: string[] = [];
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i]!;
    if (r.type === 0x0085) {
      const pos = wb.readUInt32LE(r.off);
      const kind = wb[r.off + 5];
      const cch = wb[r.off + 6]!;
      const high = wb[r.off + 7]! & 1;
      const name = high ? wb.subarray(r.off + 8, r.off + 8 + cch * 2).toString('utf16le') : wb.subarray(r.off + 8, r.off + 8 + cch).toString('latin1');
      if (kind === 0) sheetsMeta.push({ name, pos });
    } else if (r.type === 0x00fc) {
      const parts = [wb.subarray(r.off, r.off + r.len)];
      for (let j = i + 1; j < recs.length && recs[j]!.type === 0x003c; j++) parts.push(wb.subarray(recs[j]!.off, recs[j]!.off + recs[j]!.len));
      sst = readSst(parts);
    } else if (r.type === 0x000a && sheetsMeta.length) break;
  }
  const sheets: Sheet[] = [];
  for (const meta of sheetsMeta) {
    const rows: string[][] = [];
    const set = (row: number, col: number, v: string) => {
      if (row >= MAX_ROWS || col >= MAX_COLS) return;
      (rows[row] ??= [])[col] = v;
    };
    let p = meta.pos;
    let pendingFormula: { row: number; col: number } | null = null;
    while (p + 4 <= wb.length) {
      const type = wb.readUInt16LE(p);
      const len = wb.readUInt16LE(p + 2);
      const o = p + 4;
      p = o + len;
      if (type === 0x000a) break;
      if (type === 0x00fd) set(wb.readUInt16LE(o), wb.readUInt16LE(o + 2), sst[wb.readUInt32LE(o + 6)] ?? '');
      else if (type === 0x0203) set(wb.readUInt16LE(o), wb.readUInt16LE(o + 2), formatNumber(wb.readDoubleLE(o + 6)));
      else if (type === 0x027e) set(wb.readUInt16LE(o), wb.readUInt16LE(o + 2), formatNumber(rkValue(wb.readInt32LE(o + 6))));
      else if (type === 0x00bd) {
        const row = wb.readUInt16LE(o);
        const first = wb.readUInt16LE(o + 2);
        const n = (len - 6) / 6;
        for (let k = 0; k < n; k++) set(row, first + k, formatNumber(rkValue(wb.readInt32LE(o + 4 + k * 6 + 2))));
      } else if (type === 0x0204) {
        const cch = wb.readUInt16LE(o + 6);
        const high = wb[o + 8]! & 1;
        set(wb.readUInt16LE(o), wb.readUInt16LE(o + 2), high ? wb.subarray(o + 9, o + 9 + cch * 2).toString('utf16le') : wb.subarray(o + 9, o + 9 + cch).toString('latin1'));
      } else if (type === 0x0205) {
        if (wb[o + 7] === 0) set(wb.readUInt16LE(o), wb.readUInt16LE(o + 2), wb[o + 6] ? 'VRAI' : 'FAUX');
      } else if (type === 0x0006) {
        const row = wb.readUInt16LE(o);
        const col = wb.readUInt16LE(o + 2);
        if (wb.readUInt16LE(o + 12) === 0xffff) {
          const t = wb[o + 6];
          if (t === 0) pendingFormula = { row, col };
          else if (t === 1) set(row, col, wb[o + 8] ? 'VRAI' : 'FAUX');
        } else set(row, col, formatNumber(wb.readDoubleLE(o + 6)));
      } else if (type === 0x0207 && pendingFormula) {
        const cch = wb.readUInt16LE(o);
        const high = wb[o + 2]! & 1;
        set(pendingFormula.row, pendingFormula.col, high ? wb.subarray(o + 3, o + 3 + cch * 2).toString('utf16le') : wb.subarray(o + 3, o + 3 + cch).toString('latin1'));
        pendingFormula = null;
      }
    }
    sheets.push({ name: meta.name, rows: Array.from(rows, (r) => Array.from(r ?? [], (c) => c ?? '')) });
  }
  return sheets;
}

/** Table des chaînes partagées ; une chaîne coupée par un CONTINUE reprend par un octet d'options. */
function readSst(parts: Buffer[]): string[] {
  const buf = Buffer.concat(parts);
  const bounds = new Set<number>();
  let acc = 0;
  for (const part of parts.slice(0, -1)) bounds.add((acc += part.length));
  const total = buf.readUInt32LE(4);
  const out: string[] = [];
  let p = 8;
  for (let n = 0; n < total && p < buf.length; n++) {
    const cch = buf.readUInt16LE(p);
    let flags = buf[p + 2]!;
    p += 3;
    let runs = 0;
    let ext = 0;
    if (flags & 0x08) {
      runs = buf.readUInt16LE(p);
      p += 2;
    }
    if (flags & 0x04) {
      ext = buf.readUInt32LE(p);
      p += 4;
    }
    let s = '';
    for (let k = 0; k < cch && p < buf.length; k++) {
      if (bounds.has(p)) flags = buf[p++]!;
      if (flags & 1) {
        s += String.fromCharCode(buf.readUInt16LE(p));
        p += 2;
      } else s += String.fromCharCode(buf[p++]!);
    }
    p += runs * 4 + ext;
    out.push(s);
  }
  return out;
}

/* ───────────── Point d'entrée ───────────── */

export function parseSpreadsheet(buf: Buffer, filename = ''): ParsedFile {
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) {
    const names = xlsxSheetNames(buf);
    const list = names.length ? names : ['Feuille 1'];
    return { format: 'xlsx', sheets: list.map((name) => ({ name, rows: clean(readXlsx(buf, names.length ? name : undefined)) })) };
  }
  if (buf.length >= 8 && buf.readUInt32LE(0) === 0xe011cfd0) return { format: 'xls', sheets: readXls(buf).map((s) => ({ name: s.name, rows: clean(s.rows) })) };
  const { text, encoding } = decodeText(buf);
  const head = text.slice(0, 4000).trimStart().toLowerCase();
  if ((head.startsWith('<') || /\.xls$/i.test(filename)) && /<table\b/.test(text.slice(0, 200000).toLowerCase())) return { format: 'html', encoding, sheets: [{ name: 'Feuille 1', rows: clean(parseHtmlTable(text)) }] };
  if (/\.xlsx?$/i.test(filename) && /[\u0000-\u0008]/.test(text.slice(0, 1000))) throw new Error('Format de fichier non reconnu.');
  const delimiter = detectDelimiter(text);
  return { format: 'csv', encoding, delimiter, sheets: [{ name: 'CSV', rows: clean(parseCsv(text, delimiter)) }] };
}

/* ───────────── Écriture XLSX (plusieurs feuilles) ───────────── */

const xmlEncode = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const colName = (i: number) => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

function zip(entries: { name: string; data: Buffer }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const comp = deflateRawSync(e.data);
    const crc = crc32(e.data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(e.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, comp);
    centrals.push(central, name);
    offset += local.length + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** Classeur XLSX ; toutes les cellules sont écrites en texte (aucune formule interprétée). */
export function writeXlsxSheets(sheets: Sheet[]): Buffer {
  const f = (s: string) => Buffer.from(s, 'utf8');
  const sheetXml = (rows: string[][]) =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows
      .map((r, i) => `<row r="${i + 1}">${r.map((v, j) => `<c r="${colName(j)}${i + 1}" t="inlineStr"><is><t xml:space="preserve">${xmlEncode(String(v ?? ''))}</t></is></c>`).join('')}</row>`)
      .join('')}</sheetData></worksheet>`;
  return zip([
    {
      name: '[Content_Types].xml',
      data: f(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
      ),
    },
    { name: '_rels/.rels', data: f('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
    {
      name: 'xl/workbook.xml',
      data: f(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xmlEncode(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: f(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
      ),
    },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: f(sheetXml(s.rows)) })),
  ]);
}
