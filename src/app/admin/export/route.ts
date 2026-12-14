import { desc } from 'drizzle-orm';
import { db } from '@/lib/db';
import { leads } from '@/lib/db/schema';
import { getCurrentUser } from '@/lib/auth/session';
import { can } from '@/lib/auth/permissions';
import { leadWhere, parseLeadFilters } from '@/lib/leads/queries';
import { LEAD_ORIGIN_LABELS, LEAD_TYPE_LABELS, statusLabel } from '@/lib/leads/status';

export const dynamic = 'force-dynamic';

const cell = (v: unknown) => {
  let s = v === null || v === undefined ? '' : Array.isArray(v) ? v.join(', ') : v instanceof Date ? v.toISOString() : String(v);
  // Neutralise l'injection de formules dans les tableurs.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !can(user.role, 'leads:read')) return new Response('Non autorisé', { status: 401 });
  const sp = Object.fromEntries(new URL(req.url).searchParams.entries());
  const rows = await db.select().from(leads).where(leadWhere(parseLeadFilters(sp))).orderBy(desc(leads.createdAt)).limit(5000);
  const dataKeys = [...new Set(rows.flatMap((r) => Object.keys(r.data)))].sort();
  const head = ['reference', 'recue_le', 'type', 'origine', 'statut', 'entreprise', 'siren', 'siret', 'prenom', 'nom', 'email', 'telephone', 'code_postal', 'metier', 'contrat', 'complete', ...dataKeys.map((k) => `champ_${k}`)];
  const lines = rows.map((r) =>
    [
      r.reference, r.createdAt, LEAD_TYPE_LABELS[r.type], LEAD_ORIGIN_LABELS[r.origin], statusLabel(r.status), r.companyName, r.siren, r.siret, r.firstName, r.lastName,
      r.email, r.phone, r.postalCode, r.primaryTrade, r.productInterest, r.completedAt ? 'oui' : 'non',
      ...dataKeys.map((k) => r.data[k]),
    ].map(cell).join(';'),
  );
  const csv = '﻿' + [head.map(cell).join(';'), ...lines].join('\r\n');
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="demandes-${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
