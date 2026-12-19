import Link from 'next/link';
import { hasMail, requireMail } from '@/lib/emailing/server';
import { listCampaigns } from '@/lib/emailing/queries';
import { duplicateCampaignAction } from '@/lib/emailing/actions/campaigns';
import { RunButton } from '@/components/admin/veille/parts';
import { Empty, PageHeader, Table, td } from '@/components/admin/ui';
import { CampaignStatus, fmtDate, nf, Progress } from '@/components/admin/emailing/ui';

export default async function CampaignsPage(props: PageProps<'/admin/emailing/campagnes'>) {
  const user = await requireMail('mail:read');
  const sp = await props.searchParams;
  const archived = sp.archives === '1';
  const [rows, canEdit] = await Promise.all([listCampaigns(archived), hasMail(user, 'mail:campaigns')]);
  return (
    <>
      <PageHeader
        title="Campagnes"
        description="Une campagne n’envoie rien tant qu’elle n’a pas été activée après vérification du récapitulatif."
        actions={
          <div className="flex gap-2">
            {canEdit && <Link href="/admin/emailing/campagnes/nouvelle" className="btn btn-sm">Nouvelle campagne</Link>}
            <Link href={archived ? '/admin/emailing/campagnes' : '/admin/emailing/campagnes?archives=1'} className="btn-secondary btn-sm">{archived ? 'Masquer les archives' : 'Afficher les archives'}</Link>
          </div>
        }
      />
      {rows.length === 0 ? (
        <Empty>Aucune campagne.</Empty>
      ) : (
        <Table head={['Campagne', 'Statut', 'Progression', 'Acceptés', 'Échecs', 'Créée le', '']}>
          {rows.map(({ c, template, stats }) => (
            <tr key={c.id} className="hover:bg-mist/60">
              <td className={td}>
                <Link href={`/admin/emailing/campagnes/${c.id}`} className="font-bold text-navy hover:underline">{c.name}</Link>
                <div className="text-xs text-muted">{template ?? 'Sans modèle'} · {c.providerKey}{c.archivedAt ? ' · archivée' : ''}</div>
              </td>
              <td className={td}><CampaignStatus status={c.status} /></td>
              <td className={`${td} min-w-56`}>{stats.total ? <Progress value={stats.processed} max={stats.total} label="traités" /> : <span className="text-xs text-muted">Non lancée</span>}</td>
              <td className={td}>{nf(stats.accepted)}</td>
              <td className={td}>{nf(stats.failed + stats.bounced)}</td>
              <td className={`${td} text-xs text-muted`}>{fmtDate(c.createdAt, false)}</td>
              <td className={td}>{canEdit && <RunButton action={duplicateCampaignAction.bind(null, c.id)}>Dupliquer</RunButton>}</td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
