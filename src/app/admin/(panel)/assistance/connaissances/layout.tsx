import { requireChat } from '@/lib/assistance/server';
import { VeilleSubNav } from '@/components/admin/veille/parts';

export default async function KnowledgeLayout({ children }: { children: React.ReactNode }) {
  await requireChat('chat:knowledge');
  return (
    <>
      <VeilleSubNav
        label="Base de connaissances"
        links={[
          { href: '/admin/assistance/connaissances', label: 'Connaissances' },
          { href: '/admin/assistance/connaissances/intentions', label: 'Intentions' },
          { href: '/admin/assistance/connaissances/synonymes', label: 'Synonymes et expressions' },
          { href: '/admin/assistance/connaissances/tester', label: 'Tester l’assistant' },
        ]}
      />
      {children}
    </>
  );
}
