import Link from 'next/link';
import { requireClient } from '@/lib/espace-client/client-auth';
import { clientNotificationsList } from '@/lib/espace-client/queries';
import { markNotificationsRead } from '@/lib/espace-client/actions/client';
import { EcButton } from '@/components/espace-client/forms';
import { EcTitle, EmptyState, dateFr } from '@/components/espace-client/ui';

export const metadata = { title: 'Mes notifications' };

export default async function NotificationsPage() {
  const me = await requireClient();
  const list = await clientNotificationsList(me.id);
  const unread = list.some((n) => !n.readAt);
  return (
    <>
      <EcTitle title="Mes notifications" actions={unread ? <EcButton action={markNotificationsRead}>Tout marquer comme lu</EcButton> : undefined} />
      {list.length === 0 ? (
        <EmptyState>Aucune notification.</EmptyState>
      ) : (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-white">
          {list.map((n) => (
            <li key={n.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                {n.link ? (
                  <Link href={n.link} className={`hover:underline ${n.readAt ? '' : 'font-bold text-navy'}`}>
                    {n.title}
                  </Link>
                ) : (
                  <span className={n.readAt ? '' : 'font-bold text-navy'}>{n.title}</span>
                )}
                {n.body && <p className="text-sm whitespace-pre-line text-muted">{n.body}</p>}
              </div>
              <span className="text-xs text-muted">{dateFr(n.createdAt, true)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
