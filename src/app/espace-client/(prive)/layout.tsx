import { requireClient } from '@/lib/espace-client/client-auth';
import { clientLogout } from '@/lib/espace-client/actions/client';
import { unreadNotifications } from '@/lib/espace-client/queries';
import { ClientNav } from '@/components/espace-client/ClientNav';
import { getChatSettings } from '@/lib/assistance/server';

/** Espace réservé au client connecté (compte actif vérifié en base à chaque requête). */
export const dynamic = 'force-dynamic';

export default async function PriveLayout({ children }: { children: React.ReactNode }) {
  const me = await requireClient();
  const [unread, chat] = await Promise.all([unreadNotifications(me.id), getChatSettings()]);
  const name = [me.firstName, me.lastName].filter(Boolean).join(' ') || me.email;
  return (
    <div className="container-site grid gap-6 py-6 lg:grid-cols-[230px_1fr] lg:py-10">
      <aside className="min-w-0 lg:sticky lg:top-6 lg:self-start">
        <p className="mb-3 truncate text-sm text-muted">
          Connecté : <span className="font-semibold text-navy">{name}</span>
        </p>
        <ClientNav unread={unread} assistance={chat.channels.client} />
        <form action={clientLogout} className="mt-4 hidden lg:block">
          <button type="submit" className="text-sm font-semibold text-muted hover:text-navy">
            Se déconnecter
          </button>
        </form>
      </aside>
      <div className="min-w-0">
        {children}
        <form action={clientLogout} className="mt-10 lg:hidden">
          <button type="submit" className="text-sm font-semibold text-muted hover:text-navy">
            Se déconnecter
          </button>
        </form>
      </div>
    </div>
  );
}
