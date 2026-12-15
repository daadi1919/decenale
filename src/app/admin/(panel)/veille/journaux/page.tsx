import Link from 'next/link';
import { requireVeille, hasVeille } from '@/lib/veille/server';
import { listJobs, listLogs, PAGE_SIZE } from '@/lib/veille/queries';
import { cancelJobAction, pauseJobAction, resumeJobAction, retryJobAction, runQueueNowAction } from '@/lib/veille/actions/jobs';
import { JOB_STATUSES, JOB_TYPES, label } from '@/lib/veille/types';
import { RunButton } from '@/components/admin/veille/parts';
import { Badge, Card, Empty, PageHeader, Table, td } from '@/components/admin/ui';

const fmt = (d: Date | null) => (d ? d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');

export default async function LogsPage(props: PageProps<'/admin/veille/journaux'>) {
  const user = await requireVeille('veille:logs');
  const sp = await props.searchParams;
  const [jobs, logs, canRun] = await Promise.all([listJobs(sp), listLogs(sp), hasVeille(user, 'veille:run')]);
  const pages = Math.max(1, Math.ceil(jobs.total / PAGE_SIZE));
  const jobFilter = typeof sp.tache === 'string' ? sp.tache : undefined;
  const qs = (page: number) => {
    const p = new URLSearchParams();
    if (jobs.status) p.set('statut', jobs.status);
    if (jobs.type) p.set('type', jobs.type);
    if (page > 1) p.set('page', String(page));
    return p.toString();
  };

  return (
    <>
      <PageHeader
        title="Journaux d’exécution"
        description="File de tâches persistante : une seule tâche active par campagne, reprise automatique après interruption, nouvelles tentatives limitées."
        actions={canRun ? <RunButton action={runQueueNowAction} className="btn btn-sm">Traiter la file maintenant</RunButton> : undefined}
      />

      <Card title="Exécutants" className="mb-6">
        {jobs.workers.length === 0 ? (
          <p className="text-sm text-muted">Aucun exécutant n’a encore traité de tâche.</p>
        ) : (
          <ul className="grid gap-1 text-sm">
            {jobs.workers.map((w) => (
              <li key={w.id}>
                <span className="font-mono">{w.id}</span> · {w.mode} · dernier signe de vie {fmt(w.lastHeartbeatAt)} · {w.jobsProcessed} tâche(s)
                {w.lastError && <span className="text-err"> · {w.lastError}</span>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <form className="mb-4 flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-white p-3">
        <label className="grid text-xs font-semibold text-muted">
          Statut
          <select name="statut" defaultValue={jobs.status ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
            <option value="">Tous</option>
            {JOB_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Type
          <select name="type" defaultValue={jobs.type ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
            <option value="">Tous</option>
            {JOB_TYPES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <button className="btn btn-sm" type="submit">Filtrer</button>
      </form>

      {jobs.rows.length === 0 ? (
        <Empty>Aucune tâche.</Empty>
      ) : (
        <Table head={['Créée le', 'Type', 'Objet', 'Statut', 'Tentatives', 'Progression', '']}>
          {jobs.rows.map(({ j, campaign, company }) => (
            <tr key={j.id}>
              <td className={`${td} whitespace-nowrap text-xs`}>
                {fmt(j.createdAt)}
                <div className="text-muted">{j.trigger}</div>
              </td>
              <td className={td}>{label(JOB_TYPES, j.type)}</td>
              <td className={`${td} text-xs`}>
                {campaign && <Link className="link" href={`/admin/veille/campagnes/${j.campaignId}`}>{campaign}</Link>}
                {company && <Link className="link" href={`/admin/veille/entreprises/${j.companyId}`}>{company}</Link>}
                {!campaign && !company && '—'}
              </td>
              <td className={td}>
                <Badge tone={JOB_STATUSES.find((s) => s.value === j.status)?.tone}>{label(JOB_STATUSES, j.status)}</Badge>
                {j.error && <div className="mt-1 max-w-xs text-xs text-err">{j.error}</div>}
              </td>
              <td className={td}>
                {j.attempts} / {j.maxAttempts}
              </td>
              <td className={`${td} max-w-xs text-xs text-muted`}>
                {Object.entries(j.result ?? j.progress)
                  .filter(([, v]) => typeof v === 'number' || typeof v === 'string')
                  .slice(0, 6)
                  .map(([k, v]) => `${k} : ${v}`)
                  .join(' · ') || '—'}
                {j.finishedAt && <div>Terminée {fmt(j.finishedAt)}</div>}
              </td>
              <td className={`${td} grid gap-1 whitespace-nowrap`}>
                <Link className="link text-xs" href={`/admin/veille/journaux?tache=${j.id}`}>Journal</Link>
                {canRun && (j.status === 'queued' || j.status === 'running') && <RunButton action={pauseJobAction.bind(null, j.id)}>Suspendre</RunButton>}
                {canRun && j.status === 'paused' && <RunButton action={resumeJobAction.bind(null, j.id)}>Reprendre</RunButton>}
                {canRun && (j.status === 'failed' || j.status === 'cancelled') && <RunButton action={retryJobAction.bind(null, j.id)}>Relancer</RunButton>}
                {canRun && ['queued', 'running', 'paused'].includes(j.status) && <RunButton action={cancelJobAction.bind(null, j.id)}>Annuler</RunButton>}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {pages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-center gap-3 text-sm">
          {jobs.page > 1 && <Link className="link" href={`/admin/veille/journaux?${qs(jobs.page - 1)}`}>← Précédent</Link>}
          <span className="text-muted">Page {jobs.page} / {pages}</span>
          {jobs.page < pages && <Link className="link" href={`/admin/veille/journaux?${qs(jobs.page + 1)}`}>Suivant →</Link>}
        </nav>
      )}

      <Card title={jobFilter ? 'Journal de la tâche' : 'Derniers messages'} className="mt-6" actions={jobFilter ? <Link className="link text-sm" href="/admin/veille/journaux">Tous les messages</Link> : undefined}>
        {logs.length === 0 ? (
          <p className="text-sm text-muted">Aucun message.</p>
        ) : (
          <ul className="grid max-h-[32rem] gap-1 overflow-y-auto font-mono text-xs">
            {logs.map((l) => (
              <li key={l.id} className={l.level === 'error' ? 'text-err' : l.level === 'warn' ? 'text-amber-800' : ''}>
                {fmt(l.createdAt)} [{l.level}]{l.sourceKey ? ` ${l.sourceKey}` : ''} {l.message}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
