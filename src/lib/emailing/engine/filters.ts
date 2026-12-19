/**
 * Filtres multicritères des contacts, partagés par la liste des contacts, les exports et les
 * listes dynamiques (mêmes critères, même traduction SQL).
 */
import { and, eq, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { mailContacts, mailListMembers } from '@/lib/db/schema';

export const contactFiltersSchema = z.object({
  q: z.string().trim().max(200).optional().catch(undefined),
  status: z.string().trim().max(40).optional().catch(undefined),
  consent: z.string().trim().max(40).optional().catch(undefined),
  department: z.string().trim().max(400).optional().catch(undefined),
  postalCode: z.string().trim().max(400).optional().catch(undefined),
  naf: z.string().trim().max(400).optional().catch(undefined),
  city: z.string().trim().max(200).optional().catch(undefined),
  tag: z.string().trim().max(200).optional().catch(undefined),
  source: z.string().trim().max(200).optional().catch(undefined),
  listId: z.uuid().optional().catch(undefined),
  hasEmail: z.enum(['yes', 'no']).optional().catch(undefined),
  linked: z.enum(['veille', 'lead', 'any']).optional().catch(undefined),
});
export type ContactFilters = z.infer<typeof contactFiltersSchema>;

export const FILTER_KEYS = Object.keys(contactFiltersSchema.shape) as (keyof ContactFilters)[];

export function parseFilters(input: Record<string, unknown>): ContactFilters {
  const raw: Record<string, unknown> = {};
  for (const k of FILTER_KEYS) {
    const v = input[k];
    const s = Array.isArray(v) ? v[0] : v;
    if (typeof s === 'string' && s.trim()) raw[k] = s;
  }
  const parsed = contactFiltersSchema.parse(raw);
  return Object.fromEntries(Object.entries(parsed).filter(([, v]) => v !== undefined)) as ContactFilters;
}

const list = (s: string) =>
  s
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 50);

export function contactWhere(f: ContactFilters): SQL | undefined {
  const conds: (SQL | undefined)[] = [];
  if (f.q) {
    const like = `%${f.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    conds.push(
      or(
        ilike(mailContacts.email, like),
        ilike(mailContacts.lastName, like),
        ilike(mailContacts.firstName, like),
        ilike(mailContacts.companyName, like),
        ilike(mailContacts.commercialName, like),
        ilike(mailContacts.city, like),
        ilike(mailContacts.siret, like),
        ilike(mailContacts.siren, like),
        ilike(mailContacts.phone, like),
      ),
    );
  }
  if (f.status) conds.push(eq(mailContacts.status, f.status));
  if (f.consent) conds.push(eq(mailContacts.consentStatus, f.consent));
  if (f.department) conds.push(inArray(mailContacts.department, list(f.department).map((d) => d.toUpperCase())));
  if (f.postalCode) conds.push(or(...list(f.postalCode).map((p) => ilike(mailContacts.postalCode, `${p.replace(/\D/g, '')}%`))));
  if (f.naf) conds.push(or(...list(f.naf).map((p) => ilike(mailContacts.nafCode, `${p.replace(/[^0-9A-Za-z.]/g, '')}%`))));
  if (f.city) conds.push(ilike(mailContacts.city, `%${f.city}%`));
  if (f.tag) conds.push(sql`${mailContacts.tags} && array[${sql.join(list(f.tag).map((t) => sql`${t}`), sql`, `)}]::text[]`);
  if (f.source) conds.push(ilike(mailContacts.source, `%${f.source}%`));
  if (f.listId) conds.push(sql`exists (select 1 from ${mailListMembers} where ${mailListMembers.listId} = ${f.listId} and ${mailListMembers.contactId} = ${mailContacts.id})`);
  if (f.hasEmail === 'yes') conds.push(isNotNull(mailContacts.emailNormalized));
  if (f.hasEmail === 'no') conds.push(isNull(mailContacts.emailNormalized));
  if (f.linked === 'veille') conds.push(isNotNull(mailContacts.veilleCompanyId));
  if (f.linked === 'lead') conds.push(isNotNull(mailContacts.leadId));
  if (f.linked === 'any') conds.push(or(isNotNull(mailContacts.veilleCompanyId), isNotNull(mailContacts.leadId)));
  const c = conds.filter(Boolean) as SQL[];
  return c.length ? and(...c) : undefined;
}

export function filtersToQuery(f: ContactFilters): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) p.set(k, String(v));
  return p.toString();
}
