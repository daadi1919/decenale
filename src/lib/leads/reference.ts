/** Référence lisible d'une demande (« MD-2026-7K3QF2 »). Pur : utilisable hors du serveur Next.js (worker de veille). */
import { randomInt } from 'node:crypto';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function makeReference(date = new Date(), prefix = 'MD') {
  let code = '';
  for (let i = 0; i < 6; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return `${prefix}-${date.getFullYear()}-${code}`;
}
