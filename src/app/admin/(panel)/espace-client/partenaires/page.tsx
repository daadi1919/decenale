import Link from 'next/link';
import { asc } from 'drizzle-orm';
import { db } from '@/lib/db';
import { partners } from '@/lib/db/schema';
import { requireEc } from '@/lib/espace-client/server';
import { CONNECTORS, getConnector } from '@/lib/espace-client/connectors/registry';
import { deletePartner, savePartner } from '@/lib/espace-client/actions/admin-partners';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { Badge, Card, PageHeader, Table, td } from '@/components/admin/ui';
import { dateFr } from '@/components/admin/espace-client/parts';

export const metadata = { title: 'Partenaires et API — Espace client' };

export default async function PartnersPage() {
  await requireEc('ec:partners');
  const rows = await db.select().from(partners).orderBy(asc(partners.name));
  return (
    <>
      <PageHeader
        title="Partenaires et API"
        description="Aucun partenaire ni endpoint n’est configuré par défaut. Chaque partenaire est créé ici, avec son connecteur, ses environnements, ses identifiants (chiffrés côté serveur) et les opérations qu’il prend réellement en charge."
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Table head={['Partenaire', 'Connecteur', 'Environnement', 'État', 'Dernier test', '']}>
            {rows.map((p) => {
              const test = p.lastTestResult as { ok?: boolean; error?: string } | null;
              return (
                <tr key={p.id}>
                  <td className={td}>
                    <Link className="link font-bold" href={`/admin/espace-client/partenaires/${p.id}`}>{p.name}</Link>
                    {p.slug && <span className="block text-xs text-muted">{p.slug}</span>}
                  </td>
                  <td className={td}>{getConnector(p.connector).label}</td>
                  <td className={td}>{p.environment === 'production' ? <Badge tone="bg-red-100 text-red-800">Production</Badge> : <Badge>Test (sandbox)</Badge>}</td>
                  <td className={td}>{p.active ? <Badge tone="bg-emerald-100 text-emerald-800">Actif</Badge> : <Badge>Inactif</Badge>}</td>
                  <td className={td}>{p.lastTestAt ? `${dateFr(p.lastTestAt)} · ${test?.ok ? 'réussi' : 'échec'}` : 'jamais testé'}</td>
                  <td className={td}>
                    {p.active ? <span className="text-xs text-muted">Désactiver avant suppression</span> : <DangerButton action={deletePartner.bind(null, p.id)} label="Supprimer" confirmLabel={`Supprimer ${p.name}`} />}
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td className={td} colSpan={6}>Aucun partenaire. Sans partenaire, les déclarations sont conservées et traitées par le cabinet.</td>
              </tr>
            )}
          </Table>
        </div>
        <Card title="Nouveau partenaire">
          <ActionForm action={savePartner} submitLabel="Créer" redirectTo="/admin/espace-client/partenaires">
            <div className="space-y-3">
              <label className="block">
                <span className="field-label">Nom</span>
                <input name="name" required className="field-input" />
              </label>
              <label className="block">
                <span className="field-label">Identifiant technique (URL du webhook)</span>
                <input name="slug" placeholder="généré depuis le nom" className="field-input font-mono" />
              </label>
              <label className="block">
                <span className="field-label">Connecteur</span>
                <select name="connector" defaultValue="manual" className="field-input">
                  {CONNECTORS.map((c) => (
                    <option key={c.key} value={c.key}>{c.label}</option>
                  ))}
                </select>
              </label>
              <input type="hidden" name="environment" value="sandbox" />
              <p className="text-xs text-muted">Le partenaire est créé inactif, en environnement de test.</p>
            </div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
