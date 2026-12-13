import 'server-only';
import { createHmac } from 'node:crypto';
import { headers } from 'next/headers';

export function getSecret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error('AUTH_SECRET manquant ou trop court (32 caractères minimum).');
  return s;
}

export async function getClientIp(): Promise<string> {
  const h = await headers();
  return h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '0.0.0.0';
}

/** Empreinte non réversible de l'IP : utile contre les abus sans conserver l'adresse. */
export function hashIp(ip: string): string {
  return createHmac('sha256', getSecret()).update(`ip:${ip}`).digest('base64url').slice(0, 32);
}
