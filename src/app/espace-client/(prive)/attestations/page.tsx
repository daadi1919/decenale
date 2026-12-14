import { requireClient } from '@/lib/espace-client/client-auth';
import { clientDocuments } from '@/lib/espace-client/queries';
import { formatBytes } from '@/lib/espace-client/config';
import { EcTitle, EmptyState, Pill, dateFr } from '@/components/espace-client/ui';

export const metadata = { title: 'Mes attestations' };

export default async function AttestationsPage() {
  const me = await requireClient();
  const list = await clientDocuments(me.id, ['attestation']);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <EcTitle title="Mes attestations" intro="Attestations d’assurance mises à disposition par le cabinet ou l’assureur." />
      {list.length === 0 ? (
        <EmptyState>Aucune attestation n’est disponible pour le moment.</EmptyState>
      ) : (
        <ul className="grid gap-3">
          {list.map((f) => {
            const expired = f.validUntil && f.validUntil < today;
            return (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white p-4">
                <div>
                  <p className="font-bold text-navy">{f.title || f.filename}</p>
                  <p className="text-sm text-muted">
                    {f.validFrom && <>Du {dateFr(f.validFrom)} </>}
                    {f.validUntil && <>au {dateFr(f.validUntil)} </>}· {formatBytes(f.size)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {f.validUntil && <Pill tone={expired ? 'bg-slate-200 text-slate-700' : 'bg-emerald-100 text-emerald-800'}>{expired ? 'Période échue' : 'En cours de validité'}</Pill>}
                  <a href={`/espace-client/fichiers/${f.id}`} target="_blank" rel="noopener" className="btn-secondary btn-sm">
                    Consulter
                  </a>
                  <a href={`/espace-client/fichiers/${f.id}?telecharger`} className="btn btn-sm">
                    Télécharger
                  </a>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
