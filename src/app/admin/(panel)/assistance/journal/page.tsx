import Link from 'next/link';
import { and, desc, eq, lt, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatConversations, chatEvents, users } from '@/lib/db/schema';
import { requireChat } from '@/lib/assistance/server';
import { eventLabel, stateInfo } from '@/lib/assistance/config';
import { Empty, PageHeader, Table, td } from '@/components/admin/ui';

export const metadata = { title: 'Journal – Assistance' };
const PAGE = 100;

/** Données techniques affichables (aucun contenu de message n'est stocké dans le journal). */
function summary(data: Record<string, unknown> | null): string {
  if (!data) return '';
  return Object.entries(data)
    .filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object')
    .map(([k, v]) => `${k} : ${String(v).slice(0, 60)}`)
    .join(' · ');
}

export default async function JournalPage({ searchParams }: PageProps<'/admin/assistance/journal'>) {
  await requireChat('chat:logs');
  const sp = await searchParams;
  const type = typeof sp.type === 'string' ? sp.type.slice(0, 60) : '';
  const before = typeof sp.avant === 'string' && !Number.isNaN(Date.parse(sp.avant)) ? new Date(sp.avant) : null;
  const where: (SQL | undefined)[] = [type ? eq(chatEvents.type, type) : undefined, before ? lt(chatEvents.createdAt, before) : undefined];
  const [rows, types] = await Promise.all([
    db
      .select({ e: chatEvents, user: users.name, reference: chatConversations.reference })
      .from(chatEvents)
      .leftJoin(users, eq(users.id, chatEvents.userId))
      .leftJoin(chatConversations, eq(chatConversations.id, chatEvents.conversationId))
      .where(and(...where))
      .orderBy(desc(chatEvents.createdAt))
      .limit(PAGE),
    db.selectDistinct({ type: chatEvents.type }).from(chatEvents).orderBy(chatEvents.type),
  ]);
  const last = rows.at(-1)?.e.createdAt;
  return (
    <>
      <PageHeader title="Journal" description="Historique technique : transitions d’état, transferts, affectations, notifications, validations et modifications de paramètres." />
      <form method="get" className="mb-4 flex gap-2">
        <select name="type" defaultValue={type} className="field-input min-h-0 w-auto py-1.5 text-sm" aria-label="Type d’événement">
          <option value="">Tous les événements</option>
          {types.map((t) => (
            <option key={t.type} value={t.type}>
              {eventLabel(t.type)}
            </option>
          ))}
        </select>
        <button className="btn-secondary btn-sm" type="submit">
          Filtrer
        </button>
      </form>
      {rows.length === 0 ? (
        <Empty>Aucun événement.</Empty>
      ) : (
        <Table head={['Date', 'Événement', 'Conversation', 'Par', 'Détails']}>
          {rows.map(({ e, user, reference }) => (
            <tr key={e.id}>
              <td className={`${td} whitespace-nowrap`}>{e.createdAt.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'medium' })}</td>
              <td className={td}>
                {eventLabel(e.type)}
                {e.toState && <span className="block text-xs text-muted">{`${e.fromState ? stateInfo(e.fromState).label : '—'} → ${stateInfo(e.toState).label}`}</span>}
              </td>
              <td className={td}>
                {e.conversationId && reference ? (
                  <Link href={`/admin/assistance/conversations/${e.conversationId}?vue=toutes`} className="link">
                    {reference}
                  </Link>
                ) : (
                  '—'
                )}
              </td>
              <td className={td}>{user ?? 'Système'}</td>
              <td className={`${td} text-xs text-muted`}>{summary(e.data)}</td>
            </tr>
          ))}
        </Table>
      )}
      {rows.length === PAGE && last && (
        <Link href={`?${new URLSearchParams({ ...(type ? { type } : {}), avant: last.toISOString() })}`} className="link mt-4 inline-block text-sm">
          Événements plus anciens
        </Link>
      )}
    </>
  );
}
