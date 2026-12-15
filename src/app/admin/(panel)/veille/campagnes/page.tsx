import Link from 'next/link';
import { requireVeille, hasVeille } from '@/lib/veille/server';
import { listCampaigns } from '@/lib/veille/queries';
import { deleteCampaignAction, duplicateCampaignAction, runCampaignAction, setCampaignStatusAction } from '@/lib/veille/actions/campaigns';
import { describeSchedule } from '@/lib/veille/schedule';
import { CAMPAIGN_STATUSES, label } from '@/lib/veille/types';
import { DangerButton } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Badge, Empty, PageHeader, Table, td } from '@/components/admin/ui';

const fmt = (d: Date | null) => (d ? d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

export default async function CampaignsPage() {
  const user = await requireVeille('veille:campaigns');
  const canRun = await hasVeille(user, 'veille:run');
  const rows = await listCampaigns();
  return (
    <>
      <PageHeader
        title="Campagnes"
        description="Chaque campagne définit ses codes, sa zone, ses événements, son calendrier et son enrichissement. Une campagne créée est en brouillon."
        actions={<Link href="/admin/veille/campagnes/nouveau" className="btn btn-sm">Nouvelle campagne</Link>}
      />
      {rows.length === 0 ? (
        <Empty>Aucune campagne.</Empty>
      ) : (
        <Table head={['Campagne', 'Statut', 'Calendrier', 'Entreprises', 'Dernière exécution', 'Prochaine', '']}>
          {rows.map(({ c, companies }) => (
            <tr key={c.id}>
              <td className={td}>
                <Link href={`/admin/veille/campagnes/${c.id}`} className="font-bold text-navy hover:underline">{c.name}</Link>
                {c.description && <p className="text-xs text-muted">{c.description}</p>}
              </td>
              <td className={td}>
                <Badge tone={CAMPAIGN_STATUSES.find((s) => s.value === c.status)?.tone}>{label(CAMPAIGN_STATUSES, c.status)}</Badge>
              </td>
              <td className={`${td} text-xs`}>{describeSchedule(c.schedule)}</td>
              <td className={td}>
                <Link className="link" href={`/admin/veille/entreprises?campagne=${c.id}`}>{companies}</Link>
              </td>
              <td className={`${td} text-xs`}>{fmt(c.lastRunAt)}</td>
              <td className={`${td} text-xs`}>{c.status === 'active' ? fmt(c.nextRunAt) : '—'}</td>
              <td className={`${td} grid gap-1`}>
                {canRun && c.status !== 'disabled' && <RunButton action={runCampaignAction.bind(null, c.id, 'collect')}>Lancer la collecte</RunButton>}
                {c.status === 'active' ? (
                  <RunButton action={setCampaignStatusAction.bind(null, c.id, 'paused')}>Suspendre</RunButton>
                ) : (
                  <RunButton action={setCampaignStatusAction.bind(null, c.id, 'active')}>Activer</RunButton>
                )}
                <RunButton action={duplicateCampaignAction.bind(null, c.id)}>Dupliquer</RunButton>
                <DangerButton action={deleteCampaignAction.bind(null, c.id)} />
              </td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
