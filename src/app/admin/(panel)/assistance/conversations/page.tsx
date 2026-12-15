import { requireChat } from '@/lib/assistance/server';
import { tabOf } from '@/lib/assistance/admin-queries';
import { PageHeader } from '@/components/admin/ui';
import { Inbox } from '@/components/admin/assistance/Inbox';

export const metadata = { title: 'Conversations – Assistance' };

export default async function ConversationsPage({ searchParams }: PageProps<'/admin/assistance/conversations'>) {
  const user = await requireChat('chat:read');
  const sp = await searchParams;
  return (
    <>
      <PageHeader title="Conversations" description="File d’attente, conversations prises en charge et historique. La page se met à jour automatiquement." />
      <Inbox user={user} tab={tabOf(sp.vue)} q={typeof sp.q === 'string' ? sp.q : ''} selectedId={null} />
    </>
  );
}
