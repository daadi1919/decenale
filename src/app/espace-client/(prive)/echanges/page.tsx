import Link from 'next/link';
import { requireClient } from '@/lib/espace-client/client-auth';
import { clientThreads } from '@/lib/espace-client/queries';
import { EcTitle, EmptyState, dateFr } from '@/components/espace-client/ui';

export const metadata = { title: 'Mes échanges' };

export default async function EchangesPage() {
  const me = await requireClient();
  const threads = await clientThreads(me.id);
  return (
    <>
      <EcTitle title="Mes échanges" intro="Conversations liées à vos déclarations de sinistre." />
      {threads.length === 0 ? (
        <EmptyState>Aucun échange pour le moment.</EmptyState>
      ) : (
        <ul className="grid gap-2">
          {threads.map((t) => (
            <li key={t.id}>
              <Link href={`/espace-client/sinistres/${t.id}#repondre`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white p-4 hover:border-brand">
                <span className="min-w-0">
                  <span className="font-bold text-navy">Dossier {t.reference}</span>
                  {t.last && <span className="block truncate text-sm text-muted">{t.last}</span>}
                </span>
                <span className="flex items-center gap-2 text-sm text-muted">
                  {t.unread > 0 && <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-bold text-white">{t.unread} nouveau{t.unread > 1 ? 'x' : ''}</span>}
                  {dateFr(t.lastActivityAt, true)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
