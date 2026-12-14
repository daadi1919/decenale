import Link from 'next/link';
import { and, desc, eq, inArray, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db';
import { claims, ecJobs, ecLogs, partners } from '@/lib/db/schema';
import { hasEc, requireEc } from '@/lib/espace-client/server';
import { JOB_LABELS } from '@/lib/espace-client/processing';
import { cancelJob, retryJobAction, runQueueNow } from '@/lib/espace-client/actions/admin-settings';
import { RunButton } from '@/components/admin/veille/parts';
import { Badge, PageHeader, Table, td } from '@/components/admin/ui';
import { dateFr } from '@/components/admin/espace-client/parts';

export const metadata = { title: 'Journaux — Espace client' };

const JOB_STATUS: Record<string, { label: string; tone?: string }> = {
  queued: { label: 'En file' },
  running: { label: 'En cours', tone: 'bg-amber-100 text-amber-800' },
  succeeded: { label: 'Terminée', tone: 'bg-emerald-100 text-emerald-800' },
  failed: { label: 'Échec', tone: 'bg-red-100 text-red-800' },
  cancelled: { label: 'Annulée' },
  paused: { label: 'Suspendue' },
};

export default async function LogsPage({ searchParams }: PageProps<'/admin/espace-client/journaux'>) {
  const user = await requireEc('ec:logs');
  const sp = await searchParams;
  const niveau = typeof sp.niveau === 'string' && ['info', 'warning', 'error'].includes(sp.niveau) ? sp.niveau : null;
  const tache = typeof sp.tache === 'string' && sp.tache in JOB_STATUS ? (sp.tache as keyof typeof JOB_STATUS) : null;
  const logWhere: SQL[] = [];
  if (niveau) logWhere.push(eq(ecLogs.level, niveau));
  const [jobs, logs, canTransmit] = await Promise.all([
    db
      .select({ j: ecJobs, reference: claims.reference, partner: partners.name })
      .from(ecJobs)
      .leftJoin(claims, eq(claims.id, ecJobs.claimId))
      .leftJoin(partners, eq(partners.id, ecJobs.partnerId))
      .where(tache ? eq(ecJobs.status, tache as 'queued') : inArray(ecJobs.status, ['queued', 'running', 'failed', 'paused', 'succeeded', 'cancelled']))
      .orderBy(desc(ecJobs.createdAt))
      .limit(100),
    db
      .select({ l: ecLogs, reference: claims.reference, partner: partners.name })
      .from(ecLogs)
      .leftJoin(claims, eq(claims.id, ecLogs.claimId))
      .leftJoin(partners, eq(partners.id, ecLogs.partnerId))
      .where(logWhere.length ? and(...logWhere) : undefined)
      .orderBy(desc(ecLogs.createdAt))
      .limit(200),
    hasEc(user, 'ec:transmit'),
  ]);
  return (
    <>
      <PageHeader
        title="Journaux"
        description="File de traitement (transmissions, envois, synchronisations) et journal technique. Les identifiants des partenaires n’y figurent jamais."
        actions={canTransmit && <RunButton action={runQueueNow}>Traiter la file maintenant</RunButton>}
      />
      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        <span className="font-semibold">Tâches :</span>
        <Link className={`link ${!tache ? 'font-bold' : ''}`} href="/admin/espace-client/journaux">toutes</Link>
        {Object.entries(JOB_STATUS).map(([k, v]) => (
          <Link key={k} className={`link ${tache === k ? 'font-bold' : ''}`} href={`/admin/espace-client/journaux?tache=${k}`}>{v.label.toLowerCase()}</Link>
        ))}
      </div>
      <Table head={['Créée', 'Tâche', 'Dossier / partenaire', 'Statut', 'Tentatives', 'Prochain essai', 'Erreur', '']}>
        {jobs.map(({ j, reference, partner }) => (
          <tr key={j.id}>
            <td className={td}>{dateFr(j.createdAt)}</td>
            <td className={td}>{JOB_LABELS[j.type] ?? j.type}</td>
            <td className={td}>
              {reference && j.claimId ? (
                <Link className="link" href={`/admin/espace-client/sinistres/${j.claimId}`}>{reference}</Link>
              ) : null}
              {partner && <span className="block text-xs text-muted">{partner}</span>}
            </td>
            <td className={td}>
              <Badge tone={JOB_STATUS[j.status]?.tone}>{JOB_STATUS[j.status]?.label ?? j.status}</Badge>
            </td>
            <td className={td}>
              {j.attempts}/{j.maxAttempts}
            </td>
            <td className={td}>{j.status === 'queued' ? dateFr(j.runAfter) : '—'}</td>
            <td className={`${td} max-w-xs text-xs text-err`}>{j.lastError ?? ''}</td>
            <td className={`${td} whitespace-nowrap`}>
              {canTransmit && ['failed', 'cancelled', 'paused'].includes(j.status) && <RunButton action={retryJobAction.bind(null, j.id)} className="link text-sm">Relancer</RunButton>}
              {canTransmit && ['queued', 'paused', 'failed'].includes(j.status) && (
                <RunButton action={cancelJob.bind(null, j.id)} className="ml-2 text-sm text-err underline">Annuler</RunButton>
              )}
            </td>
          </tr>
        ))}
        {!jobs.length && (
          <tr>
            <td className={td} colSpan={8}>Aucune tâche.</td>
          </tr>
        )}
      </Table>

      <div className="mt-8 mb-3 flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-extrabold">Journal technique</h2>
        <span className="flex gap-2 text-sm">
          <Link className={`link ${!niveau ? 'font-bold' : ''}`} href="/admin/espace-client/journaux">tout</Link>
          <Link className={`link ${niveau === 'warning' ? 'font-bold' : ''}`} href="/admin/espace-client/journaux?niveau=warning">avertissements</Link>
          <Link className={`link ${niveau === 'error' ? 'font-bold' : ''}`} href="/admin/espace-client/journaux?niveau=error">erreurs</Link>
        </span>
      </div>
      <Table head={['Date', 'Niveau', 'Domaine', 'Message', 'Contexte']}>
        {logs.map(({ l, reference, partner }) => (
          <tr key={l.id}>
            <td className={td}>{dateFr(l.createdAt)}</td>
            <td className={td}>{l.level === 'error' ? <Badge tone="bg-red-100 text-red-800">erreur</Badge> : l.level === 'warning' ? <Badge tone="bg-amber-100 text-amber-800">avert.</Badge> : 'info'}</td>
            <td className={td}>{l.scope}</td>
            <td className={td}>{l.message}</td>
            <td className={`${td} text-xs`}>
              {reference && l.claimId && <Link className="link" href={`/admin/espace-client/sinistres/${l.claimId}`}>{reference}</Link>}
              {partner && <span className="block text-muted">{partner}</span>}
            </td>
          </tr>
        ))}
        {!logs.length && (
          <tr>
            <td className={td} colSpan={5}>Journal vide.</td>
          </tr>
        )}
      </Table>
    </>
  );
}
