import Link from 'next/link';
import { requireClient } from '@/lib/espace-client/client-auth';
import { clientContracts, contractLabel } from '@/lib/espace-client/claims';
import { EcTitle, EmptyState, Pill, dateFr } from '@/components/espace-client/ui';

export const metadata = { title: 'Mes contrats' };

export default async function ContratsPage() {
  const me = await requireClient();
  const list = await clientContracts(me.id);
  return (
    <>
      <EcTitle title="Mes contrats" intro="Les informations affichées sont celles transmises par l’assureur ou saisies par le cabinet." />
      {list.length === 0 ? (
        <EmptyState>Aucun contrat n’est encore rattaché à votre espace.</EmptyState>
      ) : (
        <ul className="grid gap-3 xl:grid-cols-2">
          {list.map(({ contract: c, productName, companyName, partnerName }) => (
            <li key={c.id}>
              <Link href={`/espace-client/contrats/${c.id}`} className="block rounded-2xl border border-line bg-white p-4 hover:border-brand">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="font-bold text-navy">{contractLabel(c, productName)}</p>
                  {c.status && <Pill>{c.status}</Pill>}
                </div>
                <p className="mt-1 text-sm text-muted">{companyName}</p>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  {c.effectiveDate && (
                    <div>
                      <dt className="text-muted">Date d’effet</dt>
                      <dd>{dateFr(c.effectiveDate)}</dd>
                    </div>
                  )}
                  {c.expiryDate && (
                    <div>
                      <dt className="text-muted">Échéance</dt>
                      <dd>{dateFr(c.expiryDate)}</dd>
                    </div>
                  )}
                  {(c.insurerName || partnerName) && (
                    <div>
                      <dt className="text-muted">Assureur</dt>
                      <dd>{c.insurerName ?? partnerName}</dd>
                    </div>
                  )}
                </dl>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
