import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireClient } from '@/lib/espace-client/client-auth';
import { clientContracts, contractLabel } from '@/lib/espace-client/claims';
import { clientDocuments } from '@/lib/espace-client/queries';
import { FILE_KIND_LABELS, formatBytes } from '@/lib/espace-client/config';
import { EcCard, EcTitle, Pill, dateFr } from '@/components/espace-client/ui';

export const metadata = { title: 'Détail du contrat' };

export default async function ContratPage({ params }: PageProps<'/espace-client/contrats/[id]'>) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const me = await requireClient();
  const found = (await clientContracts(me.id)).find((c) => c.contract.id === id);
  if (!found) notFound();
  const c = found.contract;
  const docs = (await clientDocuments(me.id, ['contract_document', 'attestation', 'other'])).filter((f) => f.contractId === c.id);
  const rows: [string, string | null][] = [
    ['Numéro de contrat', c.number],
    ['Entreprise assurée', found.companyName],
    ['Assureur', c.insurerName ?? found.partnerName],
    ['Produit', found.productName ?? c.productLabel],
    ['Type de contrat', c.contractType],
    ['Statut', c.status],
    ['Date d’effet', c.effectiveDate ? dateFr(c.effectiveDate) : null],
    ['Échéance', c.expiryDate ? dateFr(c.expiryDate) : null],
  ];
  return (
    <>
      <EcTitle
        title={contractLabel(c, found.productName)}
        back={{ href: '/espace-client/contrats', label: 'Mes contrats' }}
        actions={
          <Link href={`/espace-client/sinistres/nouveau?contrat=${c.id}`} className="btn btn-sm">
            Déclarer un sinistre sur ce contrat
          </Link>
        }
      />
      <div className="grid gap-6 xl:grid-cols-2">
        <EcCard title="Informations">
          <dl className="divide-y divide-line text-sm">
            {rows
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k} className="grid grid-cols-2 gap-3 py-2">
                  <dt className="text-muted">{k}</dt>
                  <dd className="font-semibold">{v}</dd>
                </div>
              ))}
          </dl>
          {c.lastSyncedAt && <p className="mt-3 text-xs text-muted">Informations mises à jour le {dateFr(c.lastSyncedAt, true)}.</p>}
        </EcCard>
        <EcCard title="Activités garanties">
          {c.activities.length ? (
            <ul className="list-disc pl-5 text-sm">
              {c.activities.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Non communiquées. Reportez-vous à vos documents contractuels.</p>
          )}
        </EcCard>
        <EcCard title="Garanties, plafonds et franchises" className="xl:col-span-2">
          {c.guarantees.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-sm">
                <thead className="text-xs text-muted uppercase">
                  <tr>
                    <th className="py-2 pr-3">Garantie</th>
                    <th className="py-2 pr-3">Plafond</th>
                    <th className="py-2">Franchise</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {c.guarantees.map((g, i) => (
                    <tr key={`${g.label}-${i}`}>
                      <td className="py-2 pr-3 font-semibold">{g.label}</td>
                      <td className="py-2 pr-3">{g.ceiling || '—'}</td>
                      <td className="py-2">{g.deductible || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-muted">Ces informations n’ont pas été communiquées. Seuls vos documents contractuels font foi.</p>
          )}
        </EcCard>
        <EcCard title="Documents du contrat" className="xl:col-span-2">
          {docs.length ? (
            <ul className="divide-y divide-line">
              {docs.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <a href={`/espace-client/fichiers/${f.id}`} target="_blank" rel="noopener" className="font-semibold text-navy hover:underline">
                      {f.title || f.filename}
                    </a>{' '}
                    <Pill>{FILE_KIND_LABELS[f.kind]}</Pill>
                  </span>
                  <span className="text-sm text-muted">
                    {formatBytes(f.size)} ·{' '}
                    <a href={`/espace-client/fichiers/${f.id}?telecharger`} className="link">
                      Télécharger
                    </a>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Aucun document disponible pour ce contrat.</p>
          )}
        </EcCard>
      </div>
    </>
  );
}
