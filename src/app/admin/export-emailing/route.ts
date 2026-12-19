import { NextResponse } from 'next/server';
import { asc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { mailContacts, mailCustomFields, mailListMembers, mailLists } from '@/lib/db/schema';
import { AuthError } from '@/lib/auth/session';
import { assertMail, mailAuditLog } from '@/lib/emailing/server';
import { consentInfo, contactStatusInfo } from '@/lib/emailing/config';
import { contactWhere, parseFilters } from '@/lib/emailing/engine/filters';
import { safeCell } from '@/lib/veille/export';
import { writeXlsx } from '@/lib/veille/xlsx';

export const dynamic = 'force-dynamic';

const COLUMNS: [string, (c: typeof mailContacts.$inferSelect) => unknown][] = [
  ['Civilité', (c) => c.civility],
  ['Nom', (c) => c.lastName],
  ['Prénom', (c) => c.firstName],
  ['Raison sociale', (c) => c.companyName],
  ['Nom commercial', (c) => c.commercialName],
  ['Fonction', (c) => c.jobTitle],
  ['E-mail', (c) => c.email],
  ['Téléphone', (c) => c.phone],
  ['SIREN', (c) => c.siren],
  ['SIRET', (c) => c.siret],
  ['Code NAF', (c) => c.nafCode],
  ['Activité', (c) => c.activity],
  ['Adresse', (c) => c.address],
  ['Code postal', (c) => c.postalCode],
  ['Ville', (c) => c.city],
  ['Département', (c) => c.department],
  ['Site internet', (c) => c.website],
  ['Source', (c) => c.source],
  ['Date de collecte', (c) => c.collectedAt],
  ['Consentement', (c) => consentInfo(c.consentStatus).label],
  ['Justificatif', (c) => c.consentProof],
  ['Statut', (c) => contactStatusInfo(c.status).label],
  ['Date de désinscription', (c) => c.unsubscribedAt?.toISOString().slice(0, 10)],
  ['Tags', (c) => c.tags.join(', ')],
  ['Notes', (c) => c.notes],
  ['Dernier envoi', (c) => c.lastSentAt?.toISOString().slice(0, 16).replace('T', ' ')],
  ['Nombre d’envois', (c) => c.sentCount],
];

/** Export des contacts filtrés (mêmes filtres que la liste), CSV ou Excel. */
export async function GET(req: Request) {
  let userId: string;
  try {
    userId = (await assertMail('mail:export')).id;
  } catch (e) {
    return NextResponse.json({ error: e instanceof AuthError ? e.message : 'Non autorisé.' }, { status: 403 });
  }
  const url = new URL(req.url);
  const sp = Object.fromEntries(url.searchParams.entries());
  const filters = parseFilters(sp);
  const rows = await db.select().from(mailContacts).where(contactWhere(filters)).orderBy(asc(mailContacts.companyName)).limit(100_000);
  const custom = await db.select().from(mailCustomFields).orderBy(asc(mailCustomFields.position));
  const members = new Map<string, string[]>();
  for (let i = 0; i < rows.length; i += 5000) {
    const part = rows.slice(i, i + 5000).map((r) => r.id);
    const ms = await db.select({ contactId: mailListMembers.contactId, name: mailLists.name }).from(mailListMembers).innerJoin(mailLists, eq(mailLists.id, mailListMembers.listId)).where(inArray(mailListMembers.contactId, part));
    for (const m of ms) members.set(m.contactId, [...(members.get(m.contactId) ?? []), m.name]);
  }
  const header = [...COLUMNS.map(([l]) => l), ...custom.map((c) => c.label), 'Listes'];
  const table = [header, ...rows.map((c) => [...COLUMNS.map(([, get]) => safeCell(get(c))), ...custom.map((f) => safeCell(c.customFields[f.key])), safeCell((members.get(c.id) ?? []).join(', '))])];
  await mailAuditLog('contacts.export', userId, null, { count: rows.length, format: sp.format ?? 'csv' });
  const name = `contacts-emailing-${new Date().toISOString().slice(0, 10)}`;
  if (sp.format === 'xlsx') {
    return new NextResponse(new Uint8Array(writeXlsx(table, 'Contacts')), {
      headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="${name}.xlsx"`, 'cache-control': 'no-store' },
    });
  }
  const csv = '\uFEFF' + table.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  return new NextResponse(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}.csv"`, 'cache-control': 'no-store' } });
}
