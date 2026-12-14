import { requireVeille } from '@/lib/veille/server';
import { statistics } from '@/lib/veille/queries';
import { TRANSFER_STATUSES, eventLabel, label } from '@/lib/veille/types';
import { LEAD_ORIGIN_LABELS, statusLabel } from '@/lib/leads/status';
import { Card, Empty, PageHeader, Table, td } from '@/components/admin/ui';

function Bar({ value, max, tone }: { value: number; max: number; tone: string }) {
  return (
    <div className="h-2 w-full rounded-full bg-mist" aria-hidden>
      <div className={`h-2 rounded-full ${tone}`} style={{ width: `${max ? Math.round((value / max) * 100) : 0}%` }} />
    </div>
  );
}

export default async function StatsPage(props: PageProps<'/admin/veille/statistiques'>) {
  await requireVeille('veille:stats');
  const s = await statistics(await props.searchParams);
  const months = [...new Set([...s.leadsMonthly.map((r) => r.m), ...s.companiesMonthly.map((r) => r.m)])].sort();
  const val = (m: string, origin: string) => s.leadsMonthly.find((r) => r.m === m && r.origin === origin)?.n ?? 0;
  const maxLeads = Math.max(1, ...months.map((m) => Math.max(val(m, 'inbound'), val(m, 'outbound'))));
  const maxEvents = Math.max(1, ...s.eventsByType.map((e) => e.n));
  const statusRows = [...new Set(s.leadsStatus.map((r) => r.status))];

  return (
    <>
      <PageHeader
        title="Statistiques"
        description="Demandes entrantes et prospects sortants sont toujours comptés séparément."
        actions={
          <form className="flex items-center gap-2 text-sm">
            <label htmlFor="mois" className="text-muted">Période</label>
            <select id="mois" name="mois" defaultValue={String(s.months)} className="field-input min-h-9 py-1 text-sm">
              {[3, 6, 12, 24].map((m) => (
                <option key={m} value={m}>{m} mois</option>
              ))}
            </select>
            <button className="btn btn-sm" type="submit">Afficher</button>
          </form>
        }
      />

      <Card title="Demandes par mois et par origine">
        {months.length === 0 ? (
          <Empty>Aucune donnée sur la période.</Empty>
        ) : (
          <Table head={['Mois', LEAD_ORIGIN_LABELS.inbound, LEAD_ORIGIN_LABELS.outbound, 'Entreprises détectées']}>
            {months.map((m) => (
              <tr key={m}>
                <td className={`${td} font-mono`}>{m}</td>
                <td className={td}>
                  {val(m, 'inbound')}
                  <Bar value={val(m, 'inbound')} max={maxLeads} tone="bg-navy" />
                </td>
                <td className={td}>
                  {val(m, 'outbound')}
                  <Bar value={val(m, 'outbound')} max={maxLeads} tone="bg-amber-500" />
                </td>
                <td className={td}>{s.companiesMonthly.find((r) => r.m === m)?.n ?? 0}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Statuts des demandes selon l’origine">
          {statusRows.length === 0 ? (
            <Empty>Aucune demande.</Empty>
          ) : (
            <Table head={['Statut', LEAD_ORIGIN_LABELS.inbound, LEAD_ORIGIN_LABELS.outbound]}>
              {statusRows.map((st) => (
                <tr key={st}>
                  <td className={td}>{statusLabel(st)}</td>
                  <td className={td}>{s.leadsStatus.find((r) => r.status === st && r.origin === 'inbound')?.n ?? 0}</td>
                  <td className={td}>{s.leadsStatus.find((r) => r.status === st && r.origin === 'outbound')?.n ?? 0}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        <Card title="Événements détectés par type">
          {s.eventsByType.length === 0 ? (
            <Empty>Aucun événement.</Empty>
          ) : (
            <ul className="grid gap-2 text-sm">
              {s.eventsByType.map((e) => (
                <li key={e.type}>
                  <div className="flex justify-between">
                    <span>{eventLabel(e.type)}</span>
                    <strong>{e.n}</strong>
                  </div>
                  <Bar value={e.n} max={maxEvents} tone="bg-navy" />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Opportunités par campagne">
          {s.oppsByCampaign.length === 0 ? (
            <Empty>Aucune opportunité.</Empty>
          ) : (
            <Table head={['Campagne', 'Opportunités', 'Transmises', 'Taux']}>
              {s.oppsByCampaign.map((r) => (
                <tr key={r.campaign ?? 'none'}>
                  <td className={td}>{r.campaign ?? 'Sans campagne'}</td>
                  <td className={td}>{r.n}</td>
                  <td className={td}>{r.transferred}</td>
                  <td className={td}>{r.n ? `${Math.round((r.transferred / r.n) * 100)} %` : '—'}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        <Card title="Opportunités par statut et transfert">
          <ul className="grid gap-1 text-sm">
            {s.oppsByStatus.map((r) => (
              <li key={r.status ?? 'none'} className="flex justify-between">
                <span>{r.status ?? 'Sans statut'}</span>
                <strong>{r.n}</strong>
              </li>
            ))}
          </ul>
          <hr className="my-3 border-line" />
          <ul className="grid gap-1 text-sm">
            {s.oppsByTransfer.map((r) => (
              <li key={r.status} className="flex justify-between">
                <span>{label(TRANSFER_STATUSES, r.status)}</span>
                <strong>{r.n}</strong>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Utilisation des sources" className="lg:col-span-2">
          {s.usage.length === 0 ? (
            <Empty>Aucune requête sur la période.</Empty>
          ) : (
            <Table head={['Source', 'Requêtes', 'Erreurs', 'Résultats']}>
              {s.usage.map((u) => (
                <tr key={u.key}>
                  <td className={td}>{u.key}</td>
                  <td className={td}>{u.requests}</td>
                  <td className={td}>{u.errors}</td>
                  <td className={td}>{u.results}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
