/**
 * Envoi de test d'un modèle : uniquement vers une adresse autorisée dans la configuration,
 * avec réservation de quota (les tests consomment le même quota que les campagnes) et une trace
 * dans l'historique (type « test »). Contact réel ou fictif, variables toujours résolues.
 */
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { mailContacts, mailCustomFields, mailMessages, type MailTemplateVersion } from '@/lib/db/schema';
import type { MailSettings } from '../config';
import { normalizeEmail, parseEmailList } from '../text';
import type { Db } from './db';
import { markExhausted, QUOTA_SCOPE_LABELS, recordObserved, releaseQuota, reserveStandalone, serializeKeys } from './quota';
import { renderMessage, SAMPLE_CONTACT } from './render';
import { buildOutgoing, keysFor, limitsFor, type ProviderHandle } from './tick';

export interface TestSendInput {
  version: Pick<MailTemplateVersion, 'id' | 'subject' | 'html' | 'text'>;
  to: string;
  contactId: string | null;
  settings: MailSettings;
  handle: ProviderHandle | null;
  sender: { fromName: string; fromEmail: string; replyTo: string };
  unsubscribeUrl: (id: string) => string;
  oneClickUrl: (id: string) => string;
  quoteUrl: string;
  now?: Date;
}

export async function sendTestEmail(db: Db, input: TestSendInput): Promise<{ ok: boolean; message: string }> {
  const now = input.now ?? new Date();
  const to = normalizeEmail(input.to);
  const allowed = parseEmailList(input.settings.general.testRecipients);
  if (!to || !allowed.includes(to)) return { ok: false, message: 'Cette adresse ne figure pas parmi les destinataires de test autorisés (Configuration → Paramètres généraux).' };
  const h = input.handle;
  if (!h) return { ok: false, message: 'Aucun fournisseur configuré.' };
  if (!h.active) return { ok: false, message: `Le fournisseur « ${h.provider.label} » est inactif.` };
  if (!input.sender.fromEmail) return { ok: false, message: 'Adresse d’expédition non configurée.' };
  const [contact] = input.contactId ? await db.select().from(mailContacts).where(eq(mailContacts.id, input.contactId)) : [];
  const customDefs = await db.select().from(mailCustomFields);
  const id = randomUUID();
  const rendered = renderMessage({ version: input.version, contact: contact ?? SAMPLE_CONTACT, customDefs, settings: input.settings, unsubscribeUrl: input.unsubscribeUrl(id), quoteUrl: input.quoteUrl });
  if (!rendered.ok) return { ok: false, message: `Variables sans valeur : ${rendered.missing.join(', ')}. Ajoutez une valeur de remplacement ou complétez le contact.` };
  const keys = keysFor({ settings: input.settings }, h, now);
  const q = await reserveStandalone(db, keys, limitsFor(input.settings, h));
  if (!q.ok) return { ok: false, message: `Quota atteint (${QUOTA_SCOPE_LABELS[q.scope]}) : envoi de test impossible.` };
  const serialized = serializeKeys(keys);
  const subject = `[TEST] ${rendered.subject}`;
  await db.insert(mailMessages).values({
    id,
    kind: 'test',
    contactId: contact?.id ?? null,
    toEmail: to,
    toEmailNormalized: to,
    templateVersionId: input.version.id,
    providerKey: h.provider.key,
    subject,
    html: rendered.html,
    text: rendered.text,
    status: 'processing',
    idempotencyKey: `test-${id}`,
    scheduledFor: now,
    firstAttemptAt: now,
    attempts: 1,
    quotaDay: serialized,
  });
  const res = await h.provider.send(buildOutgoing({ ...input.sender, id: null }, { subject, html: rendered.html, text: rendered.text }, to, input.oneClickUrl(id), id), `test-${id}`);
  const done = (values: Partial<typeof mailMessages.$inferInsert>) => db.update(mailMessages).set({ ...values, processedAt: new Date(), lockedAt: null, updatedAt: new Date() }).where(eq(mailMessages.id, id));
  switch (res.kind) {
    case 'accepted':
      await done({ status: 'accepted', providerMessageId: res.providerMessageId, sentAt: new Date() });
      if (res.usage?.daily != null) await recordObserved(db, keys.providerDay, res.usage.daily);
      if (res.usage?.monthly != null) await recordObserved(db, keys.providerMonth, res.usage.monthly);
      return { ok: true, message: h.provider.real ? `E-mail de test accepté par ${h.provider.label} pour ${to}.` : `Simulation : e-mail de test enregistré pour ${to} (aucun envoi réel).` };
    case 'quota_exceeded':
      await markExhausted(db, res.scope === 'monthly' ? keys.providerMonth : keys.providerDay);
      await releaseQuota(db, serialized);
      await done({ status: 'failed', lastError: res.message, quotaDay: null });
      return { ok: false, message: 'Quota du fournisseur atteint.' };
    case 'temporary':
      // Acceptation incertaine : pas de nouvel essai automatique, le quota reste compté.
      await done({ status: res.ambiguous ? 'uncertain' : 'failed', lastError: res.message });
      return { ok: false, message: `Réponse incertaine du fournisseur (${res.message}). Vérifiez la réception avant de renvoyer.` };
    default:
      await releaseQuota(db, serialized);
      await done({ status: 'failed', lastError: res.message, quotaDay: null });
      return { ok: false, message: `Envoi refusé : ${res.message}` };
  }
}
