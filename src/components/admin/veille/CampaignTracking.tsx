'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Card } from '@/components/admin/ui';
import { fmtDateTime, fmtDuration } from '@/lib/veille/format';
import { JOB_STATUSES } from '@/lib/veille/types';
import type { CampaignTracking as Tracking, TrackingJob } from '@/lib/veille/tracking';

const REFRESH_MS = 10_000;
const ACTIVE = ['running', 'queued', 'paused'];

type JobStats = Partial<Record<'requests' | 'pages' | 'fetched' | 'stored' | 'duplicates' | 'skipped' | 'people' | 'errors' | 'lookups', number>>;
interface ProgressView {
  stats?: JobStats;
  current?: { source: string | null; step: string };
  lastActivityAt?: string;
  lastError?: { at: string; message: string; source?: string | null } | null;
  notes?: string[];
}

/** État réel : une tâche « en cours » sans bail valide n'a plus de processus actif. */
function jobState(j: TrackingJob, now: number): { label: string; tone: string } {
  if (j.status === 'running' && j.lockedUntil && Date.parse(j.lockedUntil) < now)
    return { label: 'Interrompue — reprise au prochain passage', tone: 'bg-amber-100 text-amber-900' };
  if (j.status === 'queued' && j.startedAt) return { label: 'En attente du prochain passage', tone: 'bg-slate-100 text-slate-800' };
  const s = JOB_STATUSES.find((x) => x.value === j.status);
  return { label: s?.label ?? j.status, tone: s?.tone ?? '' };
}

function Metric({ k, v, changed }: { k: string; v: React.ReactNode; changed?: boolean }) {
  return (
    <div className={`rounded-xl border px-3 py-2 transition-colors duration-700 ${changed ? 'border-brand/40 bg-blue-50' : 'border-line bg-mist/50'}`}>
      <dt className="text-xs text-muted">{k}</dt>
      <dd className="font-black text-navy tabular-nums">{v}</dd>
    </div>
  );
}

/**
 * Suivi technique de la collecte, actualisé toutes les 10 secondes sans recharger la page
 * tant qu'une tâche est active (pause automatique quand l'onglet est masqué).
 */
export function CampaignTracking({ campaignId, initial }: { campaignId: string; initial: Tracking }) {
  const [data, setData] = useState(initial);
  const [now, setNow] = useState(() => Date.parse(initial.at));
  const [failed, setFailed] = useState(false);
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const prev = useRef<JobStats>(((initial.job?.progress ?? {}) as ProgressView).stats ?? {});
  const active = Boolean(data.job && ACTIVE.includes(data.job.status));

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/veille/campagnes/${campaignId}/suivi`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const next = (await res.json()) as Tracking;
      const st = ((next.job?.progress ?? {}) as ProgressView).stats ?? {};
      const diff = new Set(Object.keys(st).filter((k) => st[k as keyof JobStats] !== prev.current[k as keyof JobStats]));
      prev.current = st;
      setChanged(diff);
      setData(next);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [campaignId]);

  // Horloge locale : durée écoulée et « il y a » avancent chaque seconde.
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // Actualisation toutes les 10 s tant que la tâche est active et l'onglet visible.
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active, refresh]);

  // Les surbrillances des valeurs modifiées s'estompent.
  useEffect(() => {
    if (!changed.size) return;
    const t = window.setTimeout(() => setChanged(new Set()), 2500);
    return () => window.clearTimeout(t);
  }, [changed]);

  const job = data.job;
  if (!job) return null;
  const p = job.progress as ProgressView;
  const st = p.stats ?? {};
  const n = (v: number | undefined) => (v ?? 0).toLocaleString('fr-FR');
  const state = jobState(job, now);
  const started = job.startedAt ? Date.parse(job.startedAt) : null;
  const end = job.finishedAt ? Date.parse(job.finishedAt) : now;
  const lastActivity = p.lastActivityAt ?? job.heartbeatAt;
  const lastError = p.lastError ?? (job.error ? { at: '', message: job.error } : null);
  const t = data.totals;
  const c = (k: keyof JobStats) => changed.has(k);

  return (
    <Card
      title="Suivi technique de la collecte"
      className="mt-6"
      actions={
        <span className="flex items-center gap-2 text-xs text-muted" aria-live="polite">
          {active ? (
            <>
              <span className="relative flex size-2.5" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:hidden" />
                <span className="relative inline-flex size-2.5 rounded-full bg-emerald-500" />
              </span>
              {failed ? 'Actualisation momentanément indisponible' : `Actualisé il y a ${fmtDuration(Math.max(0, now - Date.parse(data.at)))}`}
            </>
          ) : (
            'Tâche terminée : actualisation arrêtée'
          )}
          <button type="button" onClick={() => void refresh()} className="link text-xs">
            Actualiser
          </button>
        </span>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <Badge tone={state.tone}>{state.label}</Badge>
        <span>Lancée le {fmtDateTime(job.startedAt ?? job.createdAt, { seconds: true })}</span>
        <span className="text-muted">· durée écoulée {started ? fmtDuration(end - started) : '—'}</span>
        <span className="text-muted">
          · tentative(s) interrompue(s) ou en erreur : {job.attempts}/{job.maxAttempts}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric k="Requêtes effectuées" v={n(st.requests)} changed={c('requests')} />
        <Metric k="Pages traitées" v={n(st.pages)} changed={c('pages')} />
        <Metric k="Entreprises récupérées" v={n(st.fetched)} changed={c('fetched')} />
        <Metric k="Entreprises enregistrées" v={n(st.stored)} changed={c('stored')} />
        <Metric k="Doublons (déjà en base)" v={n(st.duplicates)} changed={c('duplicates')} />
        <Metric k="Hors critères" v={n(st.skipped)} changed={c('skipped')} />
        <Metric k="Dirigeants identifiés" v={`${n(st.people)} (campagne : ${n(t.people)})`} changed={c('people')} />
        <Metric k="Erreurs" v={n(st.errors)} changed={c('errors')} />
        <Metric k="Téléphones professionnels" v={n(t.phones)} />
        <Metric k="E-mails professionnels" v={n(t.emails)} />
        <Metric k="Entreprises de la campagne" v={n(t.companies)} />
        <Metric k="Consultations par SIREN" v={n(st.lookups)} changed={c('lookups')} />
      </dl>
      <dl className="mt-3 grid gap-1 text-sm">
        <div>
          <dt className="inline text-muted">Source actuellement interrogée : </dt>
          <dd className="inline">
            {p.current?.source ?? '—'}
            {p.current?.step ? ` · ${p.current.step}` : ''}
          </dd>
        </div>
        <div>
          <dt className="inline text-muted">Dernière activité effective : </dt>
          <dd className="inline">
            {fmtDateTime(lastActivity, { seconds: true })}
            {lastActivity ? ` (il y a ${fmtDuration(Math.max(0, now - Date.parse(lastActivity)))})` : ''}
          </dd>
        </div>
        <div>
          <dt className="inline text-muted">Dernière erreur : </dt>
          <dd className="inline">
            {lastError ? (
              <span className="text-err">
                {lastError.at ? `${fmtDateTime(lastError.at, { seconds: true })} — ` : ''}
                {lastError.message}
              </span>
            ) : (
              'aucune'
            )}
          </dd>
        </div>
      </dl>
      {p.notes && p.notes.length > 0 && (
        <ul className="mt-3 list-disc pl-5 text-xs text-muted">
          {p.notes.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted">
        Heures affichées dans le fuseau Europe/Paris. Actualisation automatique toutes les 10 secondes tant que la collecte est active. Téléphones et e-mails proviennent de l’enrichissement, traité séparément de la collecte administrative.
      </p>
    </Card>
  );
}
