import Link from 'next/link';
import { asc } from 'drizzle-orm';
import { db } from '@/lib/db';
import { formDefinitions } from '@/lib/db/schema';
import { requireUser } from '@/lib/auth/session';
import { LEAD_TYPE_LABELS } from '@/lib/leads/status';
import { PageHeader, StatusPill, Table, td } from '@/components/admin/ui';

export default async function FormsPage() {
  await requireUser('forms:write');
  const forms = await db.select().from(formDefinitions).orderBy(asc(formDefinitions.key));
  return (
    <>
      <PageHeader title="Formulaires" description="Étapes et champs des formulaires publics. Chaque demande conserve la version du formulaire utilisée." />
      <Table head={['Formulaire', 'Clé', 'Type', 'Étapes', 'Champs', 'Actif']}>
        {forms.map((f) => (
          <tr key={f.key}>
            <td className={td}><Link href={`/admin/formulaires/${f.key}`} className="font-bold text-navy hover:underline">{f.name}</Link></td>
            <td className={`${td} font-mono`}>{f.key}</td>
            <td className={td}>{LEAD_TYPE_LABELS[f.type]}</td>
            <td className={td}>{f.steps.length}</td>
            <td className={td}>{f.steps.reduce((n, s) => n + s.fields.length, 0)}</td>
            <td className={td}><StatusPill status={f.active} /></td>
          </tr>
        ))}
      </Table>
    </>
  );
}
