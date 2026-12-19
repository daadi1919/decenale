'use server';

import { db } from '@/lib/db';
import { verifyUnsubscribeToken } from '@/lib/emailing/crypto';
import { applyUnsubscribe } from '@/lib/emailing/engine/unsubscribe';

export async function unsubscribeAction(token: string): Promise<{ ok: boolean; message: string }> {
  const id = verifyUnsubscribeToken(token);
  if (!id) return { ok: false, message: 'Lien invalide.' };
  const r = await applyUnsubscribe(db, id);
  return r.ok ? { ok: true, message: 'C’est fait : vous ne recevrez plus nos communications commerciales.' } : { ok: false, message: 'Lien invalide.' };
}
