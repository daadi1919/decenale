/**
 * Audience d'une campagne : contacts des listes associées (manuelles et dynamiques),
 * dédoublonnés par contact puis par adresse, filtrés par éligibilité. L'activation fige
 * l'audience dans la file d'attente (un message par destinataire autorisé).
 */
import { and, eq, inArray } from 'drizzle-orm';
import { mailCampaignLists, mailContacts, mailListMembers, mailLists, mailMessages } from '@/lib/db/schema';
import { chunk, type Exec } from './db';
import { contactWhere, parseFilters } from './filters';
import { checkEligibility, type IneligibleReason } from './eligibility';
import { suppressedSet } from './suppress';

export interface AudienceSummary {
  /** Contacts distincts des listes. */
  total: number;
  authorized: { contactId: string; email: string }[];
  excluded: Partial<Record<IneligibleReason | 'duplicate_email', number>>;
}

export async function listContactIds(db: Exec, listIds: string[]): Promise<string[]> {
  if (!listIds.length) return [];
  const lists = await db.select().from(mailLists).where(inArray(mailLists.id, listIds));
  const ids = new Set<string>();
  const manual = lists.filter((l) => l.kind !== 'dynamic').map((l) => l.id);
  if (manual.length) (await db.select({ id: mailListMembers.contactId }).from(mailListMembers).where(inArray(mailListMembers.listId, manual))).forEach((r) => ids.add(r.id));
  for (const l of lists.filter((x) => x.kind === 'dynamic')) {
    const where = contactWhere(parseFilters(l.criteria));
    // Une liste dynamique sans critère ne cible personne (jamais « toute la base » par accident).
    if (!where) continue;
    (await db.select({ id: mailContacts.id }).from(mailContacts).where(where)).forEach((r) => ids.add(r.id));
  }
  return [...ids];
}

export async function computeAudience(db: Exec, opts: { listIds: string[]; requiresOptIn: boolean; now: Date }): Promise<AudienceSummary> {
  const ids = await listContactIds(db, opts.listIds);
  const contacts: (typeof mailContacts.$inferSelect)[] = [];
  for (const part of chunk(ids, 1000)) contacts.push(...(await db.select().from(mailContacts).where(inArray(mailContacts.id, part))));
  const suppressed = await suppressedSet(db, contacts.map((c) => c.emailNormalized ?? ''));
  const excluded: AudienceSummary['excluded'] = {};
  const seen = new Set<string>();
  const authorized: AudienceSummary['authorized'] = [];
  for (const c of contacts.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    // Le délai entre deux communications est vérifié à l'envoi (le message est alors reporté).
    const e = checkEligibility({ contact: c, suppressed: suppressed.has(c.emailNormalized ?? ''), requiresOptIn: opts.requiresOptIn, minDaysBetween: 0, now: opts.now, ignoreRecent: true });
    if (!e.ok) {
      excluded[e.reason] = (excluded[e.reason] ?? 0) + 1;
      continue;
    }
    if (seen.has(c.emailNormalized!)) {
      excluded.duplicate_email = (excluded.duplicate_email ?? 0) + 1;
      continue;
    }
    seen.add(c.emailNormalized!);
    authorized.push({ contactId: c.id, email: c.emailNormalized! });
  }
  return { total: contacts.length, authorized, excluded };
}

export async function campaignListIds(db: Exec, campaignId: string): Promise<string[]> {
  return (await db.select({ id: mailCampaignLists.listId }).from(mailCampaignLists).where(eq(mailCampaignLists.campaignId, campaignId))).map((r) => r.id);
}

/** Insère les messages de l'audience (idempotent : un destinataire n'est jamais ajouté deux fois). */
export async function enqueueAudience(db: Exec, opts: { campaignId: string; providerKey: string; templateVersionId: string; authorized: AudienceSummary['authorized']; scheduledFor: Date }): Promise<number> {
  let n = 0;
  for (const part of chunk(opts.authorized, 500)) {
    const rows = await db
      .insert(mailMessages)
      .values(
        part.map((a) => ({
          kind: 'campaign',
          campaignId: opts.campaignId,
          contactId: a.contactId,
          toEmail: a.email,
          toEmailNormalized: a.email,
          templateVersionId: opts.templateVersionId,
          providerKey: opts.providerKey,
          idempotencyKey: `mc-${opts.campaignId}-${a.contactId}`,
          scheduledFor: opts.scheduledFor,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: mailMessages.id });
    n += rows.length;
  }
  return n;
}

export async function pendingCount(db: Exec, campaignId: string): Promise<number> {
  const rows = await db.select({ id: mailMessages.id }).from(mailMessages).where(and(eq(mailMessages.campaignId, campaignId), inArray(mailMessages.status, ['pending', 'processing'])));
  return rows.length;
}
