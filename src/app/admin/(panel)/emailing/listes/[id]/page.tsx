import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireMail } from '@/lib/emailing/server';
import { getList, PAGE_SIZE } from '@/lib/emailing/queries';
import { deleteListAction, removeMemberAction, saveListAction } from '@/lib/emailing/actions/lists';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Card, Empty, PageHeader, Table, td } from '@/components/admin/ui';
import { ListCriteria } from '@/components/admin/emailing/ListCriteria';
import { Consent, ContactStatus, nf, Pagination } from '@/components/admin/emailing/ui';

export default async function ListPage(props: PageProps<'/admin/emailing/listes/[id]'>) {
  await requireMail('mail:contacts');
  const { id } = await props.params;
  const sp = await props.searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const data = await getList(id, page);
  if (!data) notFound();
  const { l, rows, total } = data;
  return (
    <>
      <PageHeader
        title={l.name}
        description={`${l.kind === 'dynamic' ? 'Liste dynamique' : 'Liste manuelle'} · ${nf(total)} contact(s)`}
        back={{ href: '/admin/emailing/listes', label: 'Listes' }}
        actions={<DangerButton action={deleteListAction.bind(null, l.id)} label="Supprimer la liste" />}
      />
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <Card title="Contacts" actions={<Link className="link text-sm" href={`/admin/emailing/contacts?listId=${l.id}`}>Ouvrir dans les contacts</Link>}>
          {rows.length === 0 ? (
            <Empty>{l.kind === 'dynamic' ? 'Aucun contact ne répond aux critères (une liste sans critère ne cible personne).' : 'Liste vide : ajoutez des contacts depuis la liste des contacts ou par un import.'}</Empty>
          ) : (
            <Table head={['Contact', 'Entreprise', 'Consentement', 'Statut', '']}>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td className={td}>
                    <Link className="font-bold text-navy hover:underline" href={`/admin/emailing/contacts/${c.id}`}>{[c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || 'Sans nom'}</Link>
                    <div className="text-xs text-muted">{c.email ?? 'Sans e-mail'}</div>
                  </td>
                  <td className={td}>{c.companyName ?? '—'}</td>
                  <td className={td}><Consent status={c.consentStatus} /></td>
                  <td className={td}><ContactStatus status={c.status} /></td>
                  <td className={td}>{l.kind === 'manual' && <RunButton action={removeMemberAction.bind(null, l.id, c.id)} className="text-xs text-err underline">Retirer</RunButton>}</td>
                </tr>
              ))}
            </Table>
          )}
          <Pagination page={page} total={total} pageSize={PAGE_SIZE} href={(p) => `/admin/emailing/listes/${l.id}?page=${p}`} />
        </Card>
        <Card title="Paramètres">
          <ActionForm action={saveListAction.bind(null, l.id)} className="grid gap-4">
            <label className="field-label">
              Nom
              <input name="name" required defaultValue={l.name} className="field-input" />
            </label>
            <label className="field-label">
              Description
              <input name="description" defaultValue={l.description} className="field-input" />
            </label>
            <label className="field-label">
              Type
              <select name="kind" className="field-input" defaultValue={l.kind}>
                <option value="manual">Manuelle</option>
                <option value="dynamic">Dynamique</option>
              </select>
            </label>
            <p className="text-xs text-muted">Passer une liste manuelle en dynamique retire ses membres manuels.</p>
            <ListCriteria criteria={l.criteria} />
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
