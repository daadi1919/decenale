import { asc } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatSynonyms } from '@/lib/db/schema';
import { requireChat } from '@/lib/assistance/server';
import { saveSynonymAction, toggleSynonymAction } from '@/lib/assistance/actions';
import { Card, Empty, PageHeader, Table, td } from '@/components/admin/ui';
import { ActionForm } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';

export const metadata = { title: 'Synonymes – Assistance' };

const KINDS = { synonym: 'Synonyme', abbreviation: 'Abréviation', expression: 'Expression' } as const;

export default async function SynonymsPage() {
  await requireChat('chat:knowledge');
  const rows = await db.select().from(chatSynonyms).orderBy(asc(chatSynonyms.term));
  return (
    <>
      <PageHeader title="Synonymes et expressions" description="Avant la recherche, chaque formulation équivalente est remplacée par son terme de référence (ex. « dégât » → « sinistre », « RCD » → « décennale »)." />
      <Card className="mb-6" title="Ajouter ou compléter un terme">
        <ActionForm action={saveSynonymAction} submitLabel="Enregistrer" resetOnSuccess className="grid gap-3 md:grid-cols-[1fr_2fr_180px]">
          <label className="grid gap-1 text-sm font-semibold">
            Terme de référence
            <input name="term" required maxLength={80} className="field-input min-h-0 py-2 text-sm" />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Équivalents (séparés par des virgules)
            <input name="equivalents" required maxLength={2000} className="field-input min-h-0 py-2 text-sm" />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Nature
            <select name="kind" className="field-input min-h-0 py-2 text-sm">
              {Object.entries(KINDS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        </ActionForm>
        <p className="mt-2 text-xs text-muted">Enregistrer un terme existant remplace sa liste d’équivalents.</p>
      </Card>
      {rows.length === 0 ? (
        <Empty>Aucun synonyme.</Empty>
      ) : (
        <Table head={['Terme', 'Équivalents', 'Nature', 'État']}>
          {rows.map((s) => (
            <tr key={s.id} className={s.active ? '' : 'opacity-60'}>
              <td className={`${td} font-semibold`}>{s.term}</td>
              <td className={td}>{s.equivalents.join(', ')}</td>
              <td className={td}>{KINDS[s.kind as keyof typeof KINDS] ?? s.kind}</td>
              <td className={td}>
                <RunButton action={toggleSynonymAction.bind(null, s.id, !s.active)} className="text-xs font-semibold text-brand-dark underline">
                  {s.active ? 'Désactiver' : 'Réactiver'}
                </RunButton>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
