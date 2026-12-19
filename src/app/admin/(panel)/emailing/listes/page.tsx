import Link from 'next/link';
import { requireMail } from '@/lib/emailing/server';
import { listLists } from '@/lib/emailing/queries';
import { saveListAction } from '@/lib/emailing/actions/lists';
import { ActionForm } from '@/components/admin/ActionForm';
import { Badge, Card, Empty, PageHeader, Table, td } from '@/components/admin/ui';
import { ListCriteria } from '@/components/admin/emailing/ListCriteria';
import { fmtDate, nf } from '@/components/admin/emailing/ui';

export default async function ListsPage() {
  await requireMail('mail:contacts');
  const lists = await listLists();
  return (
    <>
      <PageHeader title="Listes de contacts" description="Listes manuelles (contacts ajoutés un par un, par import ou par sélection) et listes dynamiques (contacts répondant à des critères, recalculées à chaque utilisation). Une campagne peut viser plusieurs listes : les contacts communs ne reçoivent qu’un seul e-mail." />
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <Card title="Listes">
          {lists.length === 0 ? (
            <Empty>Aucune liste.</Empty>
          ) : (
            <Table head={['Nom', 'Type', 'Contacts', 'Mise à jour']}>
              {lists.map(({ l, count }) => (
                <tr key={l.id} className="hover:bg-mist/60">
                  <td className={td}>
                    <Link href={`/admin/emailing/listes/${l.id}`} className="font-bold text-navy hover:underline">{l.name}</Link>
                    {l.description && <div className="text-xs text-muted">{l.description}</div>}
                  </td>
                  <td className={td}>{l.kind === 'dynamic' ? <Badge tone="bg-indigo-100 text-indigo-800">Dynamique</Badge> : <Badge>Manuelle</Badge>}</td>
                  <td className={td}>{nf(count)}</td>
                  <td className={`${td} text-xs text-muted`}>{fmtDate(l.updatedAt)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        <Card title="Nouvelle liste">
          <ActionForm action={saveListAction.bind(null, null)} redirectTo="/admin/emailing/listes" submitLabel="Créer la liste" className="grid gap-4">
            <label className="field-label">
              Nom
              <input name="name" required className="field-input" />
            </label>
            <label className="field-label">
              Description
              <input name="description" className="field-input" />
            </label>
            <label className="field-label">
              Type
              <select name="kind" className="field-input" defaultValue="manual">
                <option value="manual">Manuelle</option>
                <option value="dynamic">Dynamique (selon des critères)</option>
              </select>
            </label>
            <details className="rounded-xl border border-line p-3">
              <summary className="cursor-pointer text-sm font-semibold text-navy">Critères (listes dynamiques)</summary>
              <div className="mt-3">
                <ListCriteria criteria={{}} />
              </div>
            </details>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
