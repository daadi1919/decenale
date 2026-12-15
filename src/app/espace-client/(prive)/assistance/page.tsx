import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireClient } from '@/lib/espace-client/client-auth';
import { EcTitle, dateFr } from '@/components/espace-client/ui';
import { ChatPanel } from '@/components/assistance/ChatPanel';
import { getChatSettings } from '@/lib/assistance/server';
import { listConversations, ownConversation } from '@/lib/assistance/access';
import { phaseOf } from '@/lib/assistance/view';

export const metadata = { title: 'Assistance' };

const PHASE_LABEL = { bot: 'En cours', queue: 'En attente d’un conseiller', human: 'Avec un conseiller', resolved: 'Résolue', closed: 'Clôturée' } as const;

export default async function AssistancePage({ searchParams }: PageProps<'/espace-client/assistance'>) {
  const me = await requireClient();
  const settings = await getChatSettings();
  if (!settings.channels.client) notFound();
  const sp = await searchParams;
  const actor = { channel: 'client' as const, clientId: me.id, visitorHash: null };
  const requested = typeof sp.c === 'string' ? await ownConversation(actor, sp.c).catch(() => null) : null;
  const list = await listConversations(actor, 20);
  return (
    <>
      <EcTitle title="Assistance" intro="Posez vos questions à l’assistant du cabinet. Si besoin, un conseiller reprend la même conversation, sans que vous ayez à répéter votre demande." />
      <div className="grid gap-4 xl:grid-cols-[1fr_260px]">
        <ChatPanel key={requested?.id ?? 'latest'} channel="client" accent={settings.appearance.accent} initialId={requested?.id ?? null} className="h-[min(680px,calc(100dvh-12rem))] rounded-2xl border border-line" title="Assistance" />
        {list.length > 0 && (
          <aside>
            <h2 className="mb-2 font-display text-sm font-extrabold text-navy">Mes conversations</h2>
            <ul className="grid gap-1.5">
              {list.map((c) => (
                <li key={c.id}>
                  <Link href={`/espace-client/assistance?c=${c.id}`} className={`block rounded-xl border bg-white px-3 py-2 text-sm hover:border-brand ${c.id === requested?.id ? 'border-navy' : 'border-line'}`}>
                    <span className="block truncate font-semibold text-navy">{c.subject || c.reference}</span>
                    <span className="block text-xs text-muted">
                      {PHASE_LABEL[phaseOf(c.state)]} · {dateFr(c.lastMessageAt, true)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </>
  );
}
