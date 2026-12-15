import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireVeille, hasVeille } from '@/lib/veille/server';
import { getCampaign, listGroups, listPriorities, listWatchedNaf } from '@/lib/veille/queries';
import { runCampaignAction, saveCampaignAction } from '@/lib/veille/actions/campaigns';
import { CONNECTORS, ENRICHMENT_SOURCES } from '@/lib/veille/connectors/registry';
import { describeSchedule } from '@/lib/veille/schedule';
import { CAMPAIGN_STATUSES, CONTACT_KINDS, EVENT_TYPES, JOB_STATUSES, JOB_TYPES, OPPORTUNITY_MODES, RULE_OPERATORS, SCORING_FIELDS, label, type RuleCondition } from '@/lib/veille/types';
import { ActionForm } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Badge, Card, PageHeader } from '@/components/admin/ui';
import { fmtDateTime, fmtDuration } from '@/lib/veille/format';
import type { VeilleJob } from '@/lib/db/schema';

const RULE_ROWS = 6;
const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const join = (v?: (string | number)[]) => (v ?? []).join(', ');

function Field({ label: l, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="field-label">{l}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

function RuleRows({ prefix, rules }: { prefix: 'include' | 'exclude'; rules: RuleCondition[] }) {
  return (
    <div className="grid gap-2">
      {Array.from({ length: RULE_ROWS }, (_, i) => {
        const r = rules[i];
        return (
          <div key={i} className="grid gap-2 sm:grid-cols-3">
            <select name={`${prefix}_field_${i}`} defaultValue={r?.field ?? ''} aria-label={`Champ ${i + 1}`} className="field-input text-sm">
              <option value="">—</option>
              {SCORING_FIELDS.map((f) => (
                <option key={f.value} value={f.value}>{f.label}</option>
              ))}
            </select>
            <select name={`${prefix}_op_${i}`} defaultValue={r?.operator ?? ''} aria-label={`Opérateur ${i + 1}`} className="field-input text-sm">
              <option value="">—</option>
              {RULE_OPERATORS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <input name={`${prefix}_value_${i}`} defaultValue={r?.value ?? ''} aria-label={`Valeur ${i + 1}`} placeholder="Valeur(s)" className="field-input text-sm" />
          </div>
        );
      })}
    </div>
  );
}


type JobStats = Partial<Record<'requests' | 'pages' | 'fetched' | 'stored' | 'duplicates' | 'skipped' | 'people' | 'errors' | 'lookups', number>>;
interface JobProgressView {
  stats?: JobStats;
  current?: { source: string | null; step: string };
  lastActivityAt?: string;
  lastError?: { at: string; message: string; source?: string | null } | null;
  notes?: string[];
}

/** État réel d'une tâche : une tâche « en cours » sans bail valide n'a plus de processus actif. */
function jobState(j: VeilleJob, now: number): { label: string; tone: string } {
  if (j.status === 'running' && j.lockedUntil && j.lockedUntil.getTime() < now)
    return { label: 'Interrompue — reprise au prochain passage', tone: 'bg-amber-100 text-amber-900' };
  if (j.status === 'queued' && j.startedAt) return { label: 'En attente du prochain passage', tone: 'bg-slate-100 text-slate-800' };
  const s = JOB_STATUSES.find((x) => x.value === j.status);
  return { label: s?.label ?? j.status, tone: s?.tone ?? '' };
}

function Metric({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-mist/50 px-3 py-2">
      <dt className="text-xs text-muted">{k}</dt>
      <dd className="font-black text-navy">{v}</dd>
    </div>
  );
}

function TechnicalTracking({ job, totals }: { job: VeilleJob; totals: { companies: number; people: number; phones: number; emails: number } }) {
  const now = Date.now();
  const p = job.progress as JobProgressView;
  const st = p.stats ?? {};
  const n = (v: number | undefined) => (v ?? 0).toLocaleString('fr-FR');
  const state = jobState(job, now);
  const end = job.finishedAt?.getTime() ?? now;
  const lastActivity = p.lastActivityAt ?? job.heartbeatAt?.toISOString() ?? null;
  const lastError = p.lastError ?? (job.error ? { at: '', message: job.error } : null);
  return (
    <Card title="Suivi technique de la collecte" className="mt-6">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <Badge tone={state.tone}>{state.label}</Badge>
        <span>Lancée le {fmtDateTime(job.startedAt ?? job.createdAt, { seconds: true })}</span>
        <span className="text-muted">· durée écoulée {job.startedAt ? fmtDuration(end - job.startedAt.getTime()) : '—'}</span>
        <span className="text-muted">· tentative(s) interrompue(s) ou en erreur : {job.attempts}/{job.maxAttempts}</span>
      </div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric k="Requêtes effectuées" v={n(st.requests)} />
        <Metric k="Pages traitées" v={n(st.pages)} />
        <Metric k="Entreprises récupérées" v={n(st.fetched)} />
        <Metric k="Entreprises enregistrées" v={n(st.stored)} />
        <Metric k="Doublons (déjà en base)" v={n(st.duplicates)} />
        <Metric k="Hors critères" v={n(st.skipped)} />
        <Metric k="Dirigeants identifiés" v={`${n(st.people)} (campagne : ${n(totals.people)})`} />
        <Metric k="Erreurs" v={n(st.errors)} />
        <Metric k="Téléphones professionnels" v={n(totals.phones)} />
        <Metric k="E-mails professionnels" v={n(totals.emails)} />
        <Metric k="Entreprises de la campagne" v={n(totals.companies)} />
        <Metric k="Consultations par SIREN" v={n(st.lookups)} />
      </dl>
      <dl className="mt-3 grid gap-1 text-sm">
        <div><dt className="inline text-muted">Source actuellement interrogée : </dt><dd className="inline">{p.current?.source ?? '—'}{p.current?.step ? ` · ${p.current.step}` : ''}</dd></div>
        <div><dt className="inline text-muted">Dernière activité effective : </dt><dd className="inline">{fmtDateTime(lastActivity, { seconds: true })}{lastActivity ? ` (il y a ${fmtDuration(now - new Date(lastActivity).getTime())})` : ''}</dd></div>
        <div><dt className="inline text-muted">Dernière erreur : </dt><dd className="inline">{lastError ? <span className="text-err">{lastError.at ? `${fmtDateTime(lastError.at, { seconds: true })} — ` : ''}{lastError.message}</span> : 'aucune'}</dd></div>
      </dl>
      {p.notes && p.notes.length > 0 && (
        <ul className="mt-3 list-disc pl-5 text-xs text-muted">
          {p.notes.map((x) => <li key={x}>{x}</li>)}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted">Heures affichées dans le fuseau Europe/Paris. Téléphones et e-mails proviennent de l’enrichissement, traité séparément de la collecte administrative.</p>
    </Card>
  );
}

export default async function CampaignPage(props: PageProps<'/admin/veille/campagnes/[id]'>) {
  const user = await requireVeille('veille:campaigns');
  const { id } = await props.params;
  const isNew = id === 'nouveau';
  const data = isNew ? null : await getCampaign(id);
  if (!isNew && !data) notFound();
  const [watched, groups, priorities, canRun] = await Promise.all([listWatchedNaf(), listGroups(), listPriorities(), hasVeille(user, 'veille:run')]);
  const c = data?.campaign;
  const cr = c?.criteria ?? {};
  const sch = c?.schedule;
  const en = c?.enrichment;

  return (
    <>
      <PageHeader
        title={isNew ? 'Nouvelle campagne' : c!.name}
        back={{ href: '/admin/veille/campagnes', label: 'Campagnes' }}
        description={c ? `${label(CAMPAIGN_STATUSES, c.status)} · ${describeSchedule(c.schedule)}` : 'Aucune valeur n’est présélectionnée : chaque critère est à choisir.'}
        actions={
          c && canRun && c.status !== 'disabled' ? (
            <>
              <RunButton action={runCampaignAction.bind(null, c.id, 'collect')} className="btn btn-sm">Lancer la collecte initiale</RunButton>
              <RunButton action={runCampaignAction.bind(null, c.id, 'sync')}>Synchroniser maintenant</RunButton>
            </>
          ) : undefined
        }
      />
      <ActionForm action={saveCampaignAction.bind(null, isNew ? null : id)} redirectTo={isNew ? '/admin/veille/campagnes' : undefined} className="grid gap-6">
        <Card title="Identification">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nom">
              <input name="name" required minLength={2} maxLength={160} defaultValue={c?.name} className="field-input" />
            </Field>
            <Field label="Statut" hint="Une campagne active exige des codes, des sources et une zone.">
              <select name="status" defaultValue={c?.status ?? 'draft'} className="field-input">
                {CAMPAIGN_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Description">
              <textarea name="description" rows={2} defaultValue={c?.description} className="field-input" />
            </Field>
            <Field label="Priorité des opportunités créées" hint="Les priorités se configurent dans les paramètres.">
              <select name="priorityId" defaultValue={c?.priorityId ?? ''} className="field-input">
                <option value="">Aucune (selon le scoring)</option>
                {priorities.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </Field>
          </div>
        </Card>

        <Card title="Codes NAF et groupes">
          {watched.length === 0 && groups.length === 0 ? (
            <p className="text-sm text-muted">
              Aucun code surveillé ni groupe : configurez-les dans <Link className="link" href="/admin/veille/naf">Codes NAF</Link>.
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <fieldset className="grid content-start gap-1 text-sm">
                <legend className="field-label mb-1">Codes surveillés</legend>
                {watched.map((w) => (
                  <label key={w.codeId} className="flex items-start gap-2">
                    <input type="checkbox" name="nafCodeId" value={w.codeId} defaultChecked={data?.nafIds.includes(w.codeId)} className="mt-1" />
                    <span>
                      <span className="font-mono font-bold">{w.code}</span> {w.label} <span className="text-xs text-muted">({w.nomenclatureLabel}{w.w.active ? '' : ', inactif'})</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <fieldset className="grid content-start gap-1 text-sm">
                <legend className="field-label mb-1">Groupes</legend>
                {groups.map(({ g, codes }) => (
                  <label key={g.id} className="flex items-center gap-2">
                    <input type="checkbox" name="groupId" value={g.id} defaultChecked={data?.groupIds.includes(g.id)} /> {g.name} <span className="text-xs text-muted">({codes} codes{g.active ? '' : ', inactif'})</span>
                  </label>
                ))}
              </fieldset>
            </div>
          )}
          <label className="mt-4 flex items-center gap-2 text-sm">
            <input type="checkbox" name="includeCorrespondences" defaultChecked={cr.includeCorrespondences} /> Inclure les codes correspondants des autres versions de la nomenclature (tables de correspondance importées)
          </label>
        </Card>

        <Card title="Sources et événements">
          <div className="grid gap-4 sm:grid-cols-2">
            <fieldset className="grid content-start gap-1 text-sm">
              <legend className="field-label mb-1">Sources interrogées</legend>
              {CONNECTORS.filter((k) => k.capabilities.collect).map((k) => (
                <label key={k.key} className="flex items-start gap-2">
                  <input type="checkbox" name="sources" value={k.key} defaultChecked={c?.sources.includes(k.key)} className="mt-1" />
                  <span>
                    {k.label}
                    <span className="block text-xs text-muted">{k.description}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <fieldset className="grid content-start gap-1 text-sm">
              <legend className="field-label mb-1">Événements retenus (aucun coché : tous les événements des sources)</legend>
              {EVENT_TYPES.map((e) => (
                <label key={e.value} className="flex items-center gap-2">
                  <input type="checkbox" name="eventTypes" value={e.value} defaultChecked={c?.eventTypes.includes(e.value)} /> {e.label}
                </label>
              ))}
            </fieldset>
          </div>
        </Card>

        <Card title="Zone géographique">
          <label className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" name="wholeCountry" defaultChecked={cr.wholeCountry} /> France entière (aucune restriction géographique)
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Régions (codes INSEE)" hint="ex. 11, 84 — séparés par des virgules">
              <input name="regions" defaultValue={join(cr.regions)} className="field-input" />
            </Field>
            <Field label="Départements" hint="ex. 69, 2A">
              <input name="departments" defaultValue={join(cr.departments)} className="field-input" />
            </Field>
            <Field label="Communes (codes INSEE)">
              <input name="communes" defaultValue={join(cr.communes)} className="field-input" />
            </Field>
            <Field label="Codes postaux">
              <input name="postalCodes" defaultValue={join(cr.postalCodes)} className="field-input" />
            </Field>
          </div>
        </Card>

        <Card title="Critères d’entreprise et période">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Catégories juridiques (codes INSEE à 4 chiffres)">
              <input name="legalForms" defaultValue={join(cr.legalForms)} className="field-input" />
            </Field>
            <Field label="Ancienneté minimale (mois)">
              <input name="minAgeMonths" type="number" min={0} defaultValue={cr.minAgeMonths} className="field-input" />
            </Field>
            <Field label="Ancienneté maximale (mois)">
              <input name="maxAgeMonths" type="number" min={0} defaultValue={cr.maxAgeMonths} className="field-input" />
            </Field>
            <Field label="Période : du (date de création)">
              <input name="periodFrom" type="date" defaultValue={cr.periodFrom} className="field-input" />
            </Field>
            <Field label="au">
              <input name="periodTo" type="date" defaultValue={cr.periodTo} className="field-input" />
            </Field>
            <Field label="Profondeur historique de la collecte initiale (jours)" hint="Requise si aucune période n’est indiquée.">
              <input name="historyDepthDays" type="number" min={1} defaultValue={cr.historyDepthDays} className="field-input" />
            </Field>
          </div>
          <fieldset className="mt-3 flex flex-wrap gap-4 text-sm">
            <legend className="field-label mb-1">États administratifs retenus (aucun coché : tous)</legend>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="adminStatuses" value="A" defaultChecked={cr.adminStatuses?.includes('A')} /> Actives
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="adminStatuses" value="C" defaultChecked={cr.adminStatuses?.includes('C')} /> Cessées
            </label>
          </fieldset>
        </Card>

        <Card title="Critères commerciaux">
          <p className="mb-2 text-sm text-muted">Inclusion : toutes les conditions doivent être vraies. Exclusion : une seule suffit à écarter l’entreprise. Pour « fait partie de », séparez les valeurs par des virgules.</p>
          <h3 className="mb-1 text-sm font-bold">Inclure si</h3>
          <RuleRows prefix="include" rules={cr.include ?? []} />
          <h3 className="mt-4 mb-1 text-sm font-bold">Exclure si</h3>
          <RuleRows prefix="exclude" rules={cr.exclude ?? []} />
          <Field label="Création des opportunités">
            <select name="opportunityMode" defaultValue={cr.opportunityMode ?? 'manual'} className="field-input mt-3">
              {OPPORTUNITY_MODES.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
          </Field>
        </Card>

        <Card title="Calendrier d’exécution (heure de Paris)">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Mode">
              <select name="scheduleMode" defaultValue={sch?.mode ?? ''} className="field-input">
                <option value="">Non défini</option>
                <option value="manual">Manuel uniquement</option>
                <option value="interval">À intervalle régulier</option>
                <option value="daily">Chaque jour (ou jours choisis)</option>
                <option value="monthly">Certains jours du mois</option>
              </select>
            </Field>
            <Field label="Intervalle (minutes, 15 au minimum)">
              <input name="scheduleEvery" type="number" min={15} defaultValue={sch?.mode === 'interval' ? sch.everyMinutes : undefined} className="field-input" />
            </Field>
            <Field label="Heures (HH:MM, séparées par des virgules)">
              <input name="scheduleTimes" defaultValue={sch?.mode === 'daily' || sch?.mode === 'monthly' ? join(sch.times) : ''} className="field-input" />
            </Field>
            <Field label="Jours du mois (mode mensuel)">
              <input name="scheduleDays" defaultValue={sch?.mode === 'monthly' ? join(sch.days) : ''} className="field-input" />
            </Field>
          </div>
          <fieldset className="mt-3 flex flex-wrap gap-3 text-sm">
            <legend className="field-label mb-1">Jours de la semaine (mode quotidien ; aucun coché : tous)</legend>
            {WEEKDAYS.map((d, i) => (
              <label key={d} className="flex items-center gap-1">
                <input type="checkbox" name="scheduleWeekdays" value={i + 1} defaultChecked={sch?.mode === 'daily' && sch.weekdays?.includes(i + 1)} /> {d}
              </label>
            ))}
          </fieldset>
          <p className="mt-2 text-xs text-muted">Le déclencheur planifié s’exécute au mieux toutes les 15 minutes : l’heure effective peut être décalée d’autant.</p>
        </Card>

        <Card title="Enrichissement des coordonnées professionnelles">
          <label className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" name="enrichEnabled" defaultChecked={en?.enabled} /> Activer l’enrichissement pour les entreprises de cette campagne
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Délais entre tentatives (heures)" hint="ex. 0, 24, 168 — la dernière valeur est réutilisée">
              <input name="enrichDelays" defaultValue={join(en?.delaysHours)} className="field-input" />
            </Field>
            <Field label="Nombre maximal de tentatives">
              <input name="enrichMaxAttempts" type="number" min={1} defaultValue={en?.maxAttempts} className="field-input" />
            </Field>
            <Field label="Plage horaire : début (HH:MM)">
              <input name="enrichWindowStart" defaultValue={en?.windowStart} className="field-input" />
            </Field>
            <Field label="fin (HH:MM)">
              <input name="enrichWindowEnd" defaultValue={en?.windowEnd} className="field-input" />
            </Field>
            <Field label="Arrêt">
              <select name="enrichStopWhen" defaultValue={en?.stopWhen ?? ''} className="field-input">
                <option value="">À choisir</option>
                <option value="all_found">Quand toutes les informations recherchées sont trouvées</option>
                <option value="any_found">Dès qu’une information est trouvée</option>
              </select>
            </Field>
          </div>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <fieldset className="grid content-start gap-1 text-sm">
              <legend className="field-label mb-1">Informations recherchées</legend>
              {CONTACT_KINDS.map((k) => (
                <label key={k.value} className="flex items-center gap-2">
                  <input type="checkbox" name="enrichTargets" value={k.value} defaultChecked={en?.targets.includes(k.value)} /> {k.label}
                </label>
              ))}
            </fieldset>
            <fieldset className="grid content-start gap-1 text-sm">
              <legend className="field-label mb-1">Sources d’enrichissement</legend>
              {ENRICHMENT_SOURCES.map((s) => (
                <label key={s.key} className="flex items-center gap-2">
                  <input type="checkbox" name="enrichSources" value={s.key} defaultChecked={en?.sources.includes(s.key)} /> {s.label}
                </label>
              ))}
            </fieldset>
          </div>
          <p className="mt-2 text-xs text-muted">Seules des coordonnées professionnelles publiées par l’entreprise elle-même sont recherchées. Aucune donnée n’est déduite ni inventée.</p>
        </Card>
      </ActionForm>

      {data && (() => {
        const tracked = data.jobs.find((j) => (j.type === 'collect' || j.type === 'sync') && ['running', 'queued', 'paused'].includes(j.status)) ?? data.jobs.find((j) => j.type === 'collect' || j.type === 'sync');
        return tracked ? <TechnicalTracking job={tracked} totals={data.totals} /> : null;
      })()}

      {data && (
        <Card title="Exécutions" className="mt-6">
          {data.states.length > 0 && (
            <ul className="mb-3 grid gap-1 text-sm">
              {data.states.map((s) => (
                <li key={s.sourceKey}>
                  <strong>{s.sourceKey}</strong> : collecte initiale {s.initialDone ? 'terminée' : 'non terminée'} · repère {s.watermark ?? '—'} · dernier succès {fmtDateTime(s.lastSuccessAt)}
                  {s.lastError && <span className="text-err"> · {s.lastError}</span>}
                </li>
              ))}
            </ul>
          )}
          {data.jobs.length === 0 ? (
            <p className="text-sm text-muted">Aucune tâche.</p>
          ) : (
            <ul className="grid gap-1 text-sm">
              {data.jobs.map((j) => (
                <li key={j.id} className="flex flex-wrap items-center gap-2">
                  <Badge tone={jobState(j, Date.now()).tone}>{jobState(j, Date.now()).label}</Badge>
                  {label(JOB_TYPES, j.type)} · {fmtDateTime(j.createdAt, { seconds: true })}
                  <Link className="link" href={`/admin/veille/journaux?tache=${j.id}`}>journal</Link>
                  {j.error && <span className="text-err">{j.error}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}
