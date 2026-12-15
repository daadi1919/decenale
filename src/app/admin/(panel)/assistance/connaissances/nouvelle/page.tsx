import { requireChat } from '@/lib/assistance/server';
import { PageHeader } from '@/components/admin/ui';
import { KnowledgeForm } from '@/components/admin/assistance/KnowledgeForm';

export const metadata = { title: 'Nouvelle connaissance – Assistance' };

export default async function NewKnowledgePage() {
  await requireChat('chat:knowledge');
  return (
    <>
      <PageHeader title="Nouvelle connaissance" description="Elle est créée en brouillon : soumettez-la ensuite à validation pour qu’elle puisse être publiée." back={{ href: '/admin/assistance/connaissances', label: 'Base de connaissances' }} />
      <KnowledgeForm />
    </>
  );
}
