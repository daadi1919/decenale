import 'server-only';
import { and, count, desc, eq, ilike, or, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db';
import { leads, leadStatusEnum, formTypeEnum, leadOriginEnum, type LeadStatus, type FormType, type LeadOrigin } from '@/lib/db/schema';

export interface LeadFilters {
  status?: LeadStatus;
  type?: FormType;
  /** Entrants, sortants, ou tous (non renseigné). */
  origin?: LeadOrigin;
  q?: string;
  page: number;
}

export function parseLeadFilters(sp: Record<string, string | string[] | undefined>): LeadFilters {
  const one = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : undefined);
  const status = one('statut');
  const type = one('type');
  const origin = one('origine');
  return {
    origin: leadOriginEnum.enumValues.includes(origin as LeadOrigin) ? (origin as LeadOrigin) : undefined,
    status: leadStatusEnum.enumValues.includes(status as LeadStatus) ? (status as LeadStatus) : undefined,
    type: formTypeEnum.enumValues.includes(type as FormType) ? (type as FormType) : undefined,
    q: one('q')?.trim().slice(0, 100) || undefined,
    page: Math.max(1, Number(one('page')) || 1),
  };
}

export function leadWhere(f: LeadFilters): SQL | undefined {
  const conds: SQL[] = [];
  if (f.status) conds.push(eq(leads.status, f.status));
  if (f.type) conds.push(eq(leads.type, f.type));
  if (f.origin) conds.push(eq(leads.origin, f.origin));
  if (f.q) {
    const like = `%${f.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    conds.push(
      or(
        ilike(leads.reference, like),
        ilike(leads.companyName, like),
        ilike(leads.lastName, like),
        ilike(leads.email, like),
        ilike(leads.phone, like),
        ilike(leads.siren, like),
      )!,
    );
  }
  return conds.length ? and(...conds) : undefined;
}

export const PAGE_SIZE = 25;

export async function listLeads(f: LeadFilters) {
  const where = leadWhere(f);
  const [rows, total] = await Promise.all([
    db
      .select()
      .from(leads)
      .where(where)
      .orderBy(desc(leads.createdAt))
      .limit(PAGE_SIZE)
      .offset((f.page - 1) * PAGE_SIZE),
    db.select({ total: count() }).from(leads).where(where).then((r) => r[0]?.total ?? 0),
  ]);
  return { rows, total };
}
