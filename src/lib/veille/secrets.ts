/**
 * Chiffrement des identifiants d'API enregistrés depuis le back-office (AES-256-GCM).
 * Clé dérivée d'AUTH_SECRET : les secrets ne sont jamais renvoyés au navigateur.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

function key(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error('AUTH_SECRET (32 caractères minimum) est requis pour chiffrer les identifiants.');
  return createHash('sha256').update(`veille-credentials:${secret}`).digest();
}

export function encryptJson(value: Record<string, string>): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join('.');
}

export function decryptJson(payload: string | null | undefined): Record<string, string> {
  if (!payload) return {};
  const [v, iv, tag, data] = payload.split('.');
  if (v !== 'v1' || !iv || !tag || !data) return {};
  try {
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    const out = Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]);
    return JSON.parse(out.toString('utf8')) as Record<string, string>;
  } catch {
    return {};
  }
}
