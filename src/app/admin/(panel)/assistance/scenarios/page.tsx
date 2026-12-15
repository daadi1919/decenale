import Link from 'next/link';
import { asc, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatScenarios } from '@/lib/db/schema';
import { requireChat } from '@/lib/assistance/server';
import { saveScenarioAction } from '@/lib/assistance/actions';
import { Badge, Card, Empty, PageHeader, Table, td } from '@/components/admin/ui';
import { ActionForm } from '@/components/admin/ActionForm';

export const metadata = { title: 'Scénarios – Assistance' };

export default async function ScenariosPage() {
  await requireChat('chat:scenarios');
  const rows = await db
    .select({
      s: chatScenarios,
      version: sql<number | null>`(select v.version from chat_scenario_versions v where v.id = ${chatScenarios.publishedVersionId})`,
      intents: sql<string | null>`(select string_agg(i.label, ', ') from chat_intents i where i.scenario_id = ${chatScenarios.id})`,
    })
    .from(chatScenarios)
    .orderBy(asc(chatScenarios.title));
  return (
    <>
      <PageHeader title="Scénarios" description="Parcours guidés pas à pas (questions, choix, conditions, services, transfert). Un scénario est déclenché par une intention ; les modifications se font sur un brouillon, puis sont publiées sous forme de version." />
      <Card className="mb-6" title="Nouveau scénario">
        <ActionForm action={saveScenarioAction.bind(null, null)} redirectTo="/admin/assistance/scenarios" submitLabel="Créer" className="grid gap-3 md:grid-cols-2">
          <input type="hidden" name="definition" value='{"steps":[]}' />
          <input type="hidden" name="active" value="on" />
          <label className="grid gap-1 text-sm font-semibold">
            Clé technique
            <input name="key" required maxLength={60} className="field-input min-h-0 py-2 text-sm" placeholder="ex. demande_attestation" />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Titre
            <input name="title" required maxLength={120} className="field-input min-h-0 py-2 text-sm" />
          </label>
        </ActionForm>
      </Card>
      {rows.length === 0 ? (
        <Empty>Aucun scénario. Le pack de démarrage (Base de connaissances) en propose deux en brouillon.</Empty>
      ) : (
        <Table head={['Scénario', 'Déclenché par', 'Version publiée', 'État']}>
          {rows.map(({ s, version, intents }) => (
            <tr key={s.id}>
              <td className={td}>
                <Link href={`/admin/assistance/scenarios/${s.id}`} className="font-semibold text-navy hover:underline">
                  {s.title}
                </Link>
                <span className="block font-mono text-xs text-muted">{s.key}</span>
              </td>
              <td className={td}>{intents ?? '—'}</td>
              <td className={td}>{version ? `v${version}` : <Badge tone="bg-amber-100 text-amber-800">Jamais publié</Badge>}</td>
              <td className={td}>{s.active ? <Badge tone="bg-emerald-100 text-emerald-800">Actif</Badge> : <Badge>Inactif</Badge>}</td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
