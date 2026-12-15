import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireChat } from '@/lib/assistance/server';
import { tabOf } from '@/lib/assistance/admin-queries';
import { PageHeader } from '@/components/admin/ui';
import { Inbox } from '@/components/admin/assistance/Inbox';

export const metadata = { title: 'Conversation – Assistance' };

export default async function ConversationPage({ params, searchParams }: PageProps<'/admin/assistance/conversations/[id]'>) {
  const user = await requireChat('chat:read');
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const sp = await searchParams;
  return (
    <>
      <PageHeader title="Conversations" back={{ href: '/admin/assistance/conversations', label: 'File d’attente' }} />
      <Inbox user={user} tab={tabOf(sp.vue, 'toutes')} q={typeof sp.q === 'string' ? sp.q : ''} selectedId={id} />
    </>
  );
}
