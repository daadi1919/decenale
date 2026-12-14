import Link from 'next/link';
import { requireClient } from '@/lib/espace-client/client-auth';
import { clientClaims } from '@/lib/espace-client/queries';
import { clientFacingState } from '@/lib/espace-client/config';
import { EcTitle, EmptyState, Pill, dateFr } from '@/components/espace-client/ui';

export const metadata = { title: 'Mes sinistres' };

export default async function SinistresPage() {
  const me = await requireClient();
  const list = await clientClaims(me.id);
  const drafts = list.filter((c) => c.claim.declarationState === 'draft');
  const declared = list.filter((c) => c.claim.declarationState === 'validated');
  return (
    <>
      <EcTitle
        title="Mes sinistres"
        actions={
          <Link href="/espace-client/sinistres/nouveau" className="btn btn-sm">
            Déclarer un sinistre
          </Link>
        }
      />
      {drafts.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-2 font-extrabold text-navy">Brouillons</h2>
          <ul className="grid gap-2">
            {drafts.map(({ claim }) => (
              <li key={claim.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed border-line bg-white p-4">
                <span className="text-sm">
                  Déclaration commencée le {dateFr(claim.createdAt)} · {claim.progress?.answered ?? 0} réponse(s) enregistrée(s)
                </span>
                <Link href={`/espace-client/sinistres/${claim.id}`} className="btn-secondary btn-sm">
                  Reprendre
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {declared.length === 0 ? (
        <EmptyState>Aucune déclaration validée.</EmptyState>
      ) : (
        <ul className="grid gap-3">
          {declared.map(({ claim, clientStatus }) => (
            <li key={claim.id}>
              <Link href={`/espace-client/sinistres/${claim.id}`} className="block rounded-2xl border border-line bg-white p-4 hover:border-brand">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-navy">{claim.reference}</p>
                  <Pill tone={claim.closedAt ? 'bg-slate-200 text-slate-700' : 'bg-sky text-navy'}>{clientFacingState(claim, clientStatus)}</Pill>
                </div>
                <p className="mt-1 text-sm text-muted">
                  Déclaré le {dateFr(claim.validatedAt)}
                  {claim.occurredOn && <> · survenu le {dateFr(claim.occurredOn)}</>}
                  {claim.partnerStatusLabel && <> · statut communiqué par le partenaire : {claim.partnerStatusLabel}</>}
                </p>
                {claim.summary && <p className="mt-2 line-clamp-2 text-sm">{claim.summary}</p>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
