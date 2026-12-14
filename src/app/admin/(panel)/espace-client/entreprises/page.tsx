import Link from 'next/link';
import { desc, ilike, or } from 'drizzle-orm';
import { db } from '@/lib/db';
import { insuredCompanies } from '@/lib/db/schema';
import { hasEc, requireEc } from '@/lib/espace-client/server';
import { saveCompany } from '@/lib/espace-client/actions/admin-clients';
import { ActionForm } from '@/components/admin/ActionForm';
import { Card, PageHeader, Table, td } from '@/components/admin/ui';

export const metadata = { title: 'Entreprises assurées — Espace client' };

export default async function CompaniesPage({ searchParams }: PageProps<'/admin/espace-client/entreprises'>) {
  const user = await requireEc('ec:read');
  const sp = await searchParams;
  const q = typeof sp.q === 'string' ? sp.q.trim().slice(0, 100) : '';
  const [rows, canEdit] = await Promise.all([
    db
      .select()
      .from(insuredCompanies)
      .where(q ? or(ilike(insuredCompanies.name, `%${q}%`), ilike(insuredCompanies.siren, `%${q}%`)) : undefined)
      .orderBy(desc(insuredCompanies.createdAt))
      .limit(300),
    hasEc(user, 'ec:clients'),
  ]);
  return (
    <>
      <PageHeader title="Entreprises assurées" description="Entreprises clientes du cabinet. Le rapprochement avec la veille se fait par le SIREN ; aucune entreprise de la veille n’est ajoutée automatiquement." />
      <form className="mb-4 flex gap-2">
        <input name="q" defaultValue={q} placeholder="Raison sociale ou SIREN" className="field-input max-w-xs" aria-label="Rechercher" />
        <button className="btn-secondary btn-sm">Rechercher</button>
      </form>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Table head={['Entreprise', 'SIREN', 'Ville', 'Veille']}>
            {rows.map((c) => (
              <tr key={c.id}>
                <td className={td}>
                  <Link className="link font-bold" href={`/admin/espace-client/entreprises/${c.id}`}>{c.name}</Link>
                </td>
                <td className={td}>{c.siren ?? '—'}</td>
                <td className={td}>{[c.postalCode, c.city].filter(Boolean).join(' ') || '—'}</td>
                <td className={td}>{c.veilleCompanyId ? 'Rapprochée' : '—'}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td className={td} colSpan={4}>Aucune entreprise assurée.</td>
              </tr>
            )}
          </Table>
        </div>
        {canEdit && (
          <Card title="Nouvelle entreprise">
            <ActionForm action={saveCompany} submitLabel="Créer" redirectTo="/admin/espace-client/entreprises">
              <div className="space-y-3">
                <label className="block">
                  <span className="field-label">Raison sociale</span>
                  <input name="name" required className="field-input" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="field-label">SIREN</span>
                    <input name="siren" inputMode="numeric" className="field-input" />
                  </label>
                  <label className="block">
                    <span className="field-label">SIRET</span>
                    <input name="siret" inputMode="numeric" className="field-input" />
                  </label>
                </div>
                <label className="block">
                  <span className="field-label">Adresse</span>
                  <input name="address" className="field-input" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="field-label">Code postal</span>
                    <input name="postalCode" className="field-input" />
                  </label>
                  <label className="block">
                    <span className="field-label">Ville</span>
                    <input name="city" className="field-input" />
                  </label>
                </div>
                <label className="block">
                  <span className="field-label">Représentant</span>
                  <input name="representative" className="field-input" />
                </label>
              </div>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
