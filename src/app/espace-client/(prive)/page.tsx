import Link from 'next/link';
import { requireClient } from '@/lib/espace-client/client-auth';
import { clientDashboard } from '@/lib/espace-client/queries';
import { clientFacingState } from '@/lib/espace-client/config';
import { contractLabel } from '@/lib/espace-client/claims';
import { EcCard, EcTitle, EmptyState, Pill, dateFr } from '@/components/espace-client/ui';

export const metadata = { title: 'Tableau de bord' };

export default async function DashboardPage() {
  const me = await requireClient();
  const d = await clientDashboard(me.id);
  const drafts = d.claims.filter((c) => c.claim.declarationState === 'draft');
  const open = d.claims.filter((c) => c.claim.declarationState === 'validated' && !c.claim.closedAt);
  return (
    <>
      <EcTitle
        title={`Bonjour${me.firstName ? ` ${me.firstName}` : ''}`}
        intro="Retrouvez vos contrats, vos documents et le suivi de vos déclarations."
        actions={
          <Link href="/espace-client/sinistres/nouveau" className="btn btn-sm">
            Déclarer un sinistre
          </Link>
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Contrats', value: d.contracts.length, href: '/espace-client/contrats' },
          { label: 'Sinistres en cours', value: open.length, href: '/espace-client/sinistres' },
          { label: 'Messages non lus', value: d.unreadMessages, href: '/espace-client/echanges' },
          { label: 'Documents demandés', value: d.requests.length, href: '/espace-client/sinistres' },
        ].map((s) => (
          <Link key={s.label} href={s.href} className="rounded-2xl border border-line bg-white p-4 hover:border-brand">
            <p className="text-sm text-muted">{s.label}</p>
            <p className="mt-1 text-3xl font-black text-navy">{s.value}</p>
          </Link>
        ))}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        {d.requests.length > 0 && (
          <EcCard title="Documents demandés" className="xl:col-span-2">
            <ul className="divide-y divide-line">
              {d.requests.map((r) => (
                <li key={r.request.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-semibold">{r.request.title}</span> <span className="text-sm text-muted">· dossier {r.reference}</span>
                  </span>
                  <Link href={`/espace-client/sinistres/${r.claimId}?demande=${r.request.id}#repondre`} className="btn-secondary btn-sm">
                    Transmettre
                  </Link>
                </li>
              ))}
            </ul>
          </EcCard>
        )}
        {drafts.length > 0 && (
          <EcCard title="Déclarations à terminer">
            <ul className="divide-y divide-line">
              {drafts.map(({ claim }) => (
                <li key={claim.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="text-sm">Commencée le {dateFr(claim.createdAt)}</span>
                  <Link href={`/espace-client/sinistres/${claim.id}`} className="link text-sm">
                    Reprendre
                  </Link>
                </li>
              ))}
            </ul>
          </EcCard>
        )}
        <EcCard title="Mes sinistres en cours">
          {open.length === 0 ? (
            <p className="text-muted">Aucun sinistre en cours.</p>
          ) : (
            <ul className="divide-y divide-line">
              {open.slice(0, 5).map(({ claim, clientStatus }) => (
                <li key={claim.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Link href={`/espace-client/sinistres/${claim.id}`} className="font-semibold text-navy hover:underline">
                    {claim.reference}
                  </Link>
                  <Pill>{clientFacingState(claim, clientStatus)}</Pill>
                </li>
              ))}
            </ul>
          )}
        </EcCard>
        <EcCard title="Mes contrats">
          {d.contracts.length === 0 ? (
            <p className="text-muted">Aucun contrat n’est encore rattaché à votre espace. Le cabinet les ajoutera dès qu’ils seront disponibles.</p>
          ) : (
            <ul className="divide-y divide-line">
              {d.contracts.slice(0, 5).map((c) => (
                <li key={c.contract.id} className="py-2">
                  <Link href={`/espace-client/contrats/${c.contract.id}`} className="font-semibold text-navy hover:underline">
                    {contractLabel(c.contract, c.productName)}
                  </Link>
                  <p className="text-sm text-muted">{c.companyName}</p>
                </li>
              ))}
            </ul>
          )}
        </EcCard>
        <EcCard
          title="Dernières notifications"
          actions={
            <Link href="/espace-client/notifications" className="link text-sm">
              Tout voir
            </Link>
          }
        >
          {d.notifications.length === 0 ? (
            <EmptyState>Aucune notification.</EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {d.notifications.map((n) => (
                <li key={n.id} className="py-2">
                  {n.link ? (
                    <Link href={n.link} className={`hover:underline ${n.readAt ? '' : 'font-bold'}`}>
                      {n.title}
                    </Link>
                  ) : (
                    <span className={n.readAt ? '' : 'font-bold'}>{n.title}</span>
                  )}
                  <p className="text-xs text-muted">{dateFr(n.createdAt, true)}</p>
                </li>
              ))}
            </ul>
          )}
        </EcCard>
      </div>
    </>
  );
}
