/**
 * Contrôle des fichiers envoyés (fonction pure) : le type est déterminé par la signature
 * binaire du fichier, pas par le type annoncé par le navigateur ; taille et formats autorisés
 * proviennent des réglages de l'espace client et de la question concernée.
 */
import { FILE_FORMATS } from './config';

const startsWith = (b: Buffer, sig: number[], offset = 0) => sig.every((x, i) => b[offset + i] === x);
const ascii = (b: Buffer, from: number, to: number) => b.subarray(from, to).toString('latin1');

/** Type réel du fichier d'après son contenu ; null si non reconnu. */
export function sniffMime(buf: Buffer, filename: string): string | null {
  if (buf.length < 4) return null;
  if (ascii(buf, 0, 5) === '%PDF-') return 'application/pdf';
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 12) === 'WEBP') return 'image/webp';
  if (ascii(buf, 4, 8) === 'ftyp') {
    const brand = ascii(buf, 8, 12);
    if (['heic', 'heix', 'hevc', 'hevx'].includes(brand)) return 'image/heic';
    if (['mif1', 'msf1', 'heif'].includes(brand)) return 'image/heif';
  }
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  // Formats Office : conteneur ZIP (docx, xlsx) ou OLE (doc, xls) ; l'extension départage.
  if (startsWith(buf, [0x50, 0x4b, 0x03, 0x04])) {
    if (ext === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (ext === 'xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    return null;
  }
  if (startsWith(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    if (ext === 'doc') return 'application/msword';
    if (ext === 'xls') return 'application/vnd.ms-excel';
    return null;
  }
  if (ext === 'txt' && !buf.subarray(0, 4096).includes(0)) return 'text/plain';
  return null;
}

export interface UploadRules {
  /** Types MIME autorisés (réglages généraux), éventuellement restreints par la question. */
  allowedTypes: string[];
  maxBytes: number;
  /** Images uniquement (question « photographies »). */
  imagesOnly?: boolean;
}

export type UploadCheck = { ok: true; mime: string; ext: string; filename: string } | { ok: false; error: string };

export function safeFilename(name: string, ext: string): string {
  const base = name
    .replace(/\.[^.]+$/, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${base || 'fichier'}.${ext}`;
}

export function checkUpload(buf: Buffer, filename: string, rules: UploadRules): UploadCheck {
  if (!buf.length) return { ok: false, error: 'Le fichier est vide.' };
  if (buf.length > rules.maxBytes) return { ok: false, error: `Fichier trop lourd (${(rules.maxBytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo maximum).` };
  if (!rules.allowedTypes.length) return { ok: false, error: 'Aucun format de fichier n’est encore autorisé par le cabinet.' };
  const mime = sniffMime(buf, filename);
  if (!mime) return { ok: false, error: 'Format de fichier non reconnu.' };
  if (rules.imagesOnly && !mime.startsWith('image/')) return { ok: false, error: 'Seules les photographies sont acceptées ici.' };
  if (!rules.allowedTypes.includes(mime)) return { ok: false, error: 'Ce format de fichier n’est pas accepté.' };
  const ext = FILE_FORMATS.find((f) => f.mime === mime)?.ext ?? 'bin';
  return { ok: true, mime, ext, filename: safeFilename(filename, ext) };
}

/**
 * Combine les réglages généraux et ceux d'une question : une question ne peut que restreindre
 * (formats parmi ceux autorisés, taille et nombre au plus égaux aux plafonds généraux).
 */
export function effectiveRules(
  general: { allowedTypes: string[]; maxSizeMb: number; maxFilesPerQuestion: number },
  question?: { accept?: string[]; maxSizeMb?: number; maxFiles?: number } | null,
  imagesOnly = false,
): UploadRules & { maxFiles: number } {
  const accept = (question?.accept ?? []).filter(Boolean);
  const allowedTypes = accept.length ? general.allowedTypes.filter((t) => accept.includes(t)) : general.allowedTypes;
  const maxSizeMb = Math.min(general.maxSizeMb, question?.maxSizeMb || general.maxSizeMb);
  const maxFiles = Math.min(general.maxFilesPerQuestion, question?.maxFiles || general.maxFilesPerQuestion);
  return { allowedTypes: imagesOnly ? allowedTypes.filter((t) => t.startsWith('image/')) : allowedTypes, maxBytes: Math.floor(maxSizeMb * 1024 * 1024), imagesOnly, maxFiles };
}
