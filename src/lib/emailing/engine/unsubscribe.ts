/** Désinscription depuis le lien d'un e-mail (jeton signé portant l'identifiant du message). */
import { eq } from 'drizzle-orm';
import { mailMessages } from '@/lib/db/schema';
import type { Exec } from './db';
import { suppressEmail } from './suppress';

export async function applyUnsubscribe(db: Exec, messageId: string, now = new Date()): Promise<{ ok: boolean; email?: string }> {
  const [m] = await db.select({ email: mailMessages.toEmailNormalized, contactId: mailMessages.contactId }).from(mailMessages).where(eq(mailMessages.id, messageId));
  if (!m) return { ok: false };
  await suppressEmail(db, { email: m.email, reason: 'unsubscribed', source: 'Lien de désinscription', contactId: m.contactId, now });
  return { ok: true, email: m.email };
}

/** Adresse masquée affichée sur la page publique (j***@exemple.fr). */
export function maskEmail(e: string): string {
  const [l, d] = e.split('@');
  if (!l || !d) return '';
  return `${l[0]}${'•'.repeat(Math.min(6, Math.max(1, l.length - 1)))}@${d}`;
}
