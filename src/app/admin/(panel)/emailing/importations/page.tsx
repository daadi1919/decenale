import Link from 'next/link';
import { requireMail } from '@/lib/emailing/server';
import { listImports } from '@/lib/emailing/queries';
import { Badge, Empty, PageHeader, Table, td } from '@/components/admin/ui';
import { fmtDate, nf } from '@/components/admin/emailing/ui';

const STATUS: Record<string, [string, string]> = { draft: ['À terminer', 'bg-amber-100 text-amber-800'], running: ['En cours', 'bg-indigo-100 text-indigo-800'], done: ['Terminé', 'bg-emerald-100 text-emerald-800'] };

export default async function ImportsPage() {
  await requireMail('mail:contacts');
  const rows = await listImports();
  return (
    <>
      <PageHeader
        title="Importations"
        description="Fichiers CSV, XLS ou XLSX, quelle que soit leur structure. Un import n’envoie jamais d’e-mail et ne réactive jamais un contact désinscrit ou exclu."
        actions={<Link href="/admin/emailing/importations/nouvelle" className="btn btn-sm">Nouvelle importation</Link>}
      />
      {rows.length === 0 ? (
        <Empty>Aucune importation.</Empty>
      ) : (
        <Table head={['Fichier', 'Statut', 'Analysées', 'Ajoutés', 'Mis à jour', 'Doublons', 'Invalides', 'Exclus', 'Par', 'Date']}>
          {rows.map(({ i, user }) => {
            const r = (i.report ?? {}) as Record<string, number>;
            const [label, tone] = STATUS[i.status] ?? [i.status, ''];
            return (
              <tr key={i.id} className="hover:bg-mist/60">
                <td className={td}>
                  <Link className="font-bold text-navy hover:underline" href={`/admin/emailing/importations/${i.id}`}>{i.filename}</Link>
                  <div className="text-xs uppercase text-muted">{i.format}</div>
                </td>
                <td className={td}><Badge tone={tone}>{label}</Badge></td>
                <td className={td}>{r.analysed != null ? nf(r.analysed) : '—'}</td>
                <td className={td}>{r.added != null ? nf(r.added) : '—'}</td>
                <td className={td}>{r.updated != null ? nf(r.updated) : '—'}</td>
                <td className={td}>{r.duplicates != null ? nf((r.duplicates ?? 0) + (r.duplicatesInFile ?? 0)) : '—'}</td>
                <td className={td}>{r.invalid != null ? nf(r.invalid) : '—'}</td>
                <td className={td}>{r.excluded != null ? nf(r.excluded) : '—'}</td>
                <td className={`${td} text-xs`}>{user ?? '—'}</td>
                <td className={`${td} text-xs text-muted`}>{fmtDate(i.completedAt ?? i.createdAt)}</td>
              </tr>
            );
          })}
        </Table>
      )}
    </>
  );
}
