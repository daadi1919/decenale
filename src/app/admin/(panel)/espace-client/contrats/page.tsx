import Link from 'next/link';
import { and, desc, eq, ilike, or, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { contracts, insuredCompanies, partners } from '@/lib/db/schema';
import { contractOptions } from '@/lib/espace-client/admin-queries';
import { hasEc, requireEc } from '@/lib/espace-client/server';
import { saveContract } from '@/lib/espace-client/actions/admin-clients';
import { ActionForm } from '@/components/admin/ActionForm';
import { Card, PageHeader, Table, td } from '@/components/admin/ui';
import { ContractFields, dateFr } from '@/components/admin/espace-client/parts';

export const metadata = { title: 'Contrats — Espace client' };

const uuid = (v: unknown) => (typeof v === 'string' && z.uuid().safeParse(v).success ? v : undefined);

export default async function ContractsPage({ searchParams }: PageProps<'/admin/espace-client/contrats'>) {
  const user = await requireEc('ec:read');
  const sp = await searchParams;
  const q = typeof sp.q === 'string' ? sp.q.trim().slice(0, 100) : '';
  const companyId = uuid(sp.entreprise);
  const where: SQL[] = [];
  if (q) where.push(or(ilike(contracts.number, `%${q}%`), ilike(insuredCompanies.name, `%${q}%`), ilike(contracts.insurerName, `%${q}%`))!);
  if (companyId) where.push(eq(contracts.companyId, companyId));
  const [rows, canEdit] = await Promise.all([
    db
      .select({ c: contracts, company: insuredCompanies.name, partner: partners.name })
      .from(contracts)
      .innerJoin(insuredCompanies, eq(insuredCompanies.id, contracts.companyId))
      .leftJoin(partners, eq(partners.id, contracts.partnerId))
      .where(where.length ? and(...where) : undefined)
      .orderBy(desc(contracts.createdAt))
      .limit(300),
    hasEc(user, 'ec:contracts'),
  ]);
  const options = canEdit ? await contractOptions() : null;
  return (
    <>
      <PageHeader title="Contrats" description="Contrats saisis par le cabinet ou récupérés auprès des partenaires. Les garanties, plafonds et franchises ne sont affichés que s’ils ont été renseignés ou transmis." />
      <form className="mb-4 flex gap-2">
        <input name="q" defaultValue={q} placeholder="Numéro, entreprise, assureur" className="field-input max-w-xs" aria-label="Rechercher" />
        <button className="btn-secondary btn-sm">Rechercher</button>
      </form>
      <Table head={['Contrat', 'Entreprise', 'Partenaire', 'Statut', 'Échéance', 'Source']}>
        {rows.map(({ c, company, partner }) => (
          <tr key={c.id}>
            <td className={td}>
              <Link className="link font-bold" href={`/admin/espace-client/contrats/${c.id}`}>{c.number ?? c.productLabel ?? 'Contrat'}</Link>
              {c.productLabel && c.number && <span className="block text-xs text-muted">{c.productLabel}</span>}
            </td>
            <td className={td}>{company}</td>
            <td className={td}>{partner ?? c.insurerName ?? '—'}</td>
            <td className={td}>{c.status ?? '—'}</td>
            <td className={td}>{dateFr(c.expiryDate, false)}</td>
            <td className={td}>{c.source === 'manual' ? 'Saisie' : 'Partenaire'}</td>
          </tr>
        ))}
        {!rows.length && (
          <tr>
            <td className={td} colSpan={6}>Aucun contrat.</td>
          </tr>
        )}
      </Table>
      {options && (
        <Card title="Saisir un contrat" className="mt-6">
          <ActionForm action={saveContract} submitLabel="Créer le contrat" redirectTo="/admin/espace-client/contrats">
            <ContractFields {...options} defaults={{ companyId, clientId: uuid(sp.client) }} />
          </ActionForm>
        </Card>
      )}
    </>
  );
}
