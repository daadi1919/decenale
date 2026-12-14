import Link from 'next/link';
import { notFound } from 'next/navigation';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { claims, clientFiles, contractHistory, contracts, insuredCompanies, partners, users } from '@/lib/db/schema';
import { hasEc, requireEc } from '@/lib/espace-client/server';
import { contractOptions } from '@/lib/espace-client/admin-queries';
import { deleteContract, saveContract } from '@/lib/espace-client/actions/admin-clients';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { Card, PageHeader } from '@/components/admin/ui';
import { ContractFields, dateFr, DocumentUploadForm, FilesTable } from '@/components/admin/espace-client/parts';

const FIELD_LABELS: Record<string, string> = {
  created: 'Création',
  number: 'Numéro',
  status: 'Statut',
  effectiveDate: 'Date d’effet',
  expiryDate: 'Échéance',
  guarantees: 'Garanties',
  activities: 'Activités',
  insurerName: 'Assureur',
  productLabel: 'Produit',
  contractType: 'Type',
  externalId: 'Identifiant partenaire',
  partnerId: 'Partenaire',
  productId: 'Produit partenaire',
  clientId: 'Compte client',
  companyId: 'Entreprise',
};

const short = (v: unknown) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s && s.length > 80 ? `${s.slice(0, 80)}…` : (s ?? '—');
};

export default async function ContractPage({ params }: PageProps<'/admin/espace-client/contrats/[id]'>) {
  const user = await requireEc('ec:read');
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [row] = await db
    .select({ c: contracts, company: insuredCompanies.name, partner: partners.name })
    .from(contracts)
    .innerJoin(insuredCompanies, eq(insuredCompanies.id, contracts.companyId))
    .leftJoin(partners, eq(partners.id, contracts.partnerId))
    .where(eq(contracts.id, id));
  if (!row) notFound();
  const { c } = row;
  const canEdit = await hasEc(user, 'ec:contracts');
  const [history, files, claimRows, options] = await Promise.all([
    db
      .select({ h: contractHistory, author: users.name })
      .from(contractHistory)
      .leftJoin(users, eq(users.id, contractHistory.userId))
      .where(eq(contractHistory.contractId, id))
      .orderBy(desc(contractHistory.createdAt))
      .limit(100),
    db.select().from(clientFiles).where(eq(clientFiles.contractId, id)).orderBy(desc(clientFiles.createdAt)),
    db.select({ id: claims.id, reference: claims.reference }).from(claims).where(eq(claims.contractId, id)).orderBy(desc(claims.createdAt)),
    canEdit ? contractOptions() : null,
  ]);
  return (
    <>
      <PageHeader
        title={c.number ? `Contrat ${c.number}` : (c.productLabel ?? 'Contrat')}
        back={{ href: '/admin/espace-client/contrats', label: 'Contrats' }}
        description={
          <>
            <Link className="link" href={`/admin/espace-client/entreprises/${c.companyId}`}>{row.company}</Link>
            {row.partner ? ` · ${row.partner}` : ''} · {c.source === 'manual' ? 'saisi par le cabinet' : `récupéré auprès du partenaire (dernière synchronisation : ${dateFr(c.lastSyncedAt)})`}
          </>
        }
        actions={canEdit && c.source === 'manual' && !claimRows.length && <DangerButton action={deleteContract.bind(null, c.id)} label="Supprimer le contrat" />}
      />
      {c.source !== 'manual' && (
        <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Ce contrat est alimenté par le partenaire : une modification manuelle sera remplacée à la prochaine synchronisation si le partenaire renvoie une autre valeur.
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title="Contrat">
            {options ? (
              <ActionForm action={saveContract}>
                <ContractFields contract={c} {...options} />
              </ActionForm>
            ) : (
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                <div>Assureur : {c.insurerName ?? '—'}</div>
                <div>Statut : {c.status ?? '—'}</div>
                <div>Effet : {dateFr(c.effectiveDate, false)}</div>
                <div>Échéance : {dateFr(c.expiryDate, false)}</div>
              </dl>
            )}
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="Sinistres liés">
            <ul className="space-y-1 text-sm">
              {claimRows.map((k) => (
                <li key={k.id}>
                  <Link className="link" href={`/admin/espace-client/sinistres/${k.id}`}>{k.reference}</Link>
                </li>
              ))}
              {!claimRows.length && <li className="text-muted">Aucun.</li>}
            </ul>
          </Card>
          <Card title="Historique">
            <ol className="space-y-2 text-sm">
              {history.map(({ h, author }) => (
                <li key={h.id}>
                  <span className="text-xs text-muted">
                    {dateFr(h.createdAt)} · {h.source === 'partner' ? 'partenaire' : (author ?? 'cabinet')}
                  </span>
                  <ul className="list-disc pl-5">
                    {Object.entries(h.changes).map(([k, v]) => (
                      <li key={k}>
                        {FIELD_LABELS[k] ?? k} : {k === 'created' ? short(v.to) : `${short(v.from)} → ${short(v.to)}`}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
              {!history.length && <li className="text-muted">Aucun changement enregistré.</li>}
            </ol>
          </Card>
        </div>
      </div>
      <h2 className="mt-8 mb-3 text-lg font-extrabold">Documents et attestations</h2>
      <FilesTable files={files} canEdit={canEdit} />
      {canEdit && (
        <Card title="Déposer un document ou une attestation" className="mt-4">
          <DocumentUploadForm contractId={c.id} companyId={c.companyId} clientId={c.clientId} />
        </Card>
      )}
    </>
  );
}
