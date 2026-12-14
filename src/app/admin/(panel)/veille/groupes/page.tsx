import Link from 'next/link';
import { requireVeille } from '@/lib/veille/server';
import { listGroups } from '@/lib/veille/queries';
import { deleteGroupAction, duplicateGroupAction } from '@/lib/veille/actions/groups';
import { DangerButton } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Badge, Empty, PageHeader, Table, td } from '@/components/admin/ui';

export default async function GroupsPage() {
  await requireVeille('veille:groups');
  const groups = await listGroups();
  return (
    <>
      <PageHeader
        title="Groupes de codes NAF"
        description="Regroupements libres de codes, réutilisables dans plusieurs campagnes. Aucun groupe n’est prédéfini."
        actions={<Link href="/admin/veille/groupes/nouveau" className="btn btn-sm">Nouveau groupe</Link>}
      />
      {groups.length === 0 ? (
        <Empty>Aucun groupe.</Empty>
      ) : (
        <Table head={['Nom', 'Description', 'Codes', 'État', '']}>
          {groups.map(({ g, codes }) => (
            <tr key={g.id}>
              <td className={td}>
                <Link href={`/admin/veille/groupes/${g.id}`} className="font-bold text-navy hover:underline">{g.name}</Link>
              </td>
              <td className={`${td} text-muted`}>{g.description || '—'}</td>
              <td className={td}>{codes}</td>
              <td className={td}>
                <Badge tone={g.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}>{g.active ? 'Actif' : 'Inactif'}</Badge>
              </td>
              <td className={`${td} whitespace-nowrap`}>
                <RunButton action={duplicateGroupAction.bind(null, g.id)}>Dupliquer</RunButton> <DangerButton action={deleteGroupAction.bind(null, g.id)} />
              </td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
