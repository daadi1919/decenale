import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/auth/session';
import { getEntity } from '@/lib/admin/entities';
import { Empty, PageHeader, StatusPill, Table, td } from '@/components/admin/ui';

const fmt = (v: string) => (v ? new Date(v).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');

export default async function EntityListPage(props: PageProps<'/admin/[entity]'>) {
  const { entity } = await props.params;
  const cfg = getEntity(entity);
  if (!cfg) notFound();
  await requireUser(cfg.permission);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows: any[] = await db.select().from(cfg.table).orderBy(...cfg.orderBy());
  return (
    <>
      <PageHeader
        title={cfg.label}
        description={cfg.description}
        actions={<Link href={`/admin/${cfg.key}/nouveau`} className="btn btn-sm">+ Ajouter</Link>}
      />
      {rows.length === 0 ? (
        <Empty>Aucun élément pour le moment.</Empty>
      ) : (
        <Table head={[...cfg.columns.map((c) => c.label), '']}>
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-mist/60">
              {cfg.columns.map((c, i) => {
                const v = c.value(r);
                return (
                  <td key={c.label} className={td}>
                    {c.kind === 'status' ? (
                      <StatusPill status={v as 'draft' | 'published'} />
                    ) : c.kind === 'date' ? (
                      fmt(v)
                    ) : i === 0 ? (
                      <Link href={`/admin/${cfg.key}/${r.id}`} className="font-bold text-navy hover:underline">{v || '(sans titre)'}</Link>
                    ) : (
                      <span className="text-muted">{v}</span>
                    )}
                  </td>
                );
              })}
              <td className={`${td} text-right`}>
                <Link href={`/admin/${cfg.key}/${r.id}`} className="link text-sm">Modifier</Link>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
