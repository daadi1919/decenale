/**
 * Chiffrement des secrets du module (clé API, secret des webhooks) : AES-256-GCM authentifié.
 * La clé maîtresse vient de la variable d'environnement serveur EMAILING_ENCRYPTION_KEY
 * (32 octets encodés en base64, ou 64 caractères hexadécimaux), jamais de la base.
 * Les données associées (AAD) lient chaque valeur chiffrée à son fournisseur et à son champ :
 * un chiffré recopié dans un autre champ ne se déchiffre pas.
 * Aucune fonction de ce fichier n'écrit de secret dans les journaux.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export class MissingMasterKeyError extends Error {
  constructor() {
    super('Clé maîtresse absente ou invalide : définissez EMAILING_ENCRYPTION_KEY (32 octets en base64) dans les variables d’environnement du serveur.');
  }
}

export function parseMasterKey(raw: string | undefined): Buffer | null {
  if (!raw) return null;
  const v = raw.trim();
  if (/^[0-9a-f]{64}$/i.test(v)) return Buffer.from(v, 'hex');
  const b = Buffer.from(v, 'base64');
  return b.length === 32 ? b : null;
}

export const masterKeyConfigured = (env: Record<string, string | undefined> = process.env) => parseMasterKey(env.EMAILING_ENCRYPTION_KEY) !== null;

function masterKey(key?: Buffer): Buffer {
  const k = key ?? parseMasterKey(process.env.EMAILING_ENCRYPTION_KEY);
  if (!k) throw new MissingMasterKeyError();
  return k;
}

/** Format : v1.<iv base64>.<tag base64>.<données base64>. */
export function encryptSecret(plain: string, aad: string, key?: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', masterKey(key), iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join('.');
}

/** Renvoie null si la valeur est absente, altérée, ou chiffrée avec une autre clé ou pour un autre champ. */
export function decryptSecret(payload: string | null | undefined, aad: string, key?: Buffer): string | null {
  if (!payload) return null;
  const k = masterKey(key);
  const [v, iv, tag, data] = payload.split('.');
  if (v !== 'v1' || !iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', k, Buffer.from(iv, 'base64'));
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** Indice affiché à la place d'une clé enregistrée : préfixe et 4 derniers caractères. */
export function secretHint(secret: string): string {
  const s = secret.trim();
  if (s.length <= 10) return '••••';
  return `${s.slice(0, 3)}…${s.slice(-4)}`;
}

/* ───────────── Jetons de désinscription (signés, sans état) ───────────── */

function tokenKey(secret = process.env.AUTH_SECRET): Buffer {
  if (!secret || secret.length < 32) throw new Error('AUTH_SECRET (32 caractères minimum) est requis pour signer les liens de désinscription.');
  return createHmac('sha256', 'emailing-unsubscribe').update(secret).digest();
}

const sign = (messageId: string, secret?: string) => createHmac('sha256', tokenKey(secret)).update(`unsub:v1:${messageId}`).digest().subarray(0, 18).toString('base64url');

/** Jeton porté par le lien de désinscription d'un message : identifiant du message + signature. */
export function unsubscribeToken(messageId: string, secret?: string): string {
  return `${messageId}.${sign(messageId, secret)}`;
}

export function verifyUnsubscribeToken(token: string, secret?: string): string | null {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{24})$/.exec(token ?? '');
  if (!m) return null;
  const expected = Buffer.from(sign(m[1]!, secret));
  const got = Buffer.from(m[2]!);
  return expected.length === got.length && timingSafeEqual(expected, got) ? m[1]! : null;
}
