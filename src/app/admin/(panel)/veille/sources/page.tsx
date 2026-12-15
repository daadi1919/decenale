import { requireVeille } from '@/lib/veille/server';
import { listSourcesState } from '@/lib/veille/queries';
import { deleteSourceAction, saveSourceAction, testSourceAction } from '@/lib/veille/actions/sources';
import { CONNECTORS } from '@/lib/veille/connectors/registry';
import { decryptJson } from '@/lib/veille/secrets';
import { eventLabel } from '@/lib/veille/types';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Badge, Card, PageHeader } from '@/components/admin/ui';

const fmt = (d: Date | null) => (d ? d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

export default async function SourcesPage() {
  await requireVeille('veille:sources');
  const { rows, usage } = await listSourcesState();

  return (
    <>
      <PageHeader
        title="Sources et API"
        description="Sources officielles et gratuites. Aucune n’est activée par défaut ; les identifiants sont chiffrés en base et ne sont jamais réaffichés."
      />
      <div className="grid gap-6">
        {CONNECTORS.map((k) => {
          const row = rows.find((r) => r.key === k.key);
          let stored: Record<string, string> = {};
          try {
            stored = decryptJson(row?.credentials);
          } catch {
            stored = {};
          }
          const u = usage.find((x) => x.key === k.key);
          return (
            <Card
              key={k.key}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  {k.label}
                  <Badge tone={row?.enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}>{row?.enabled ? 'Active' : 'Inactive'}</Badge>
                </span>
              }
              actions={row ? <RunButton action={testSourceAction.bind(null, k.key)}>Tester la connexion</RunButton> : undefined}
            >
              <p className="text-sm text-muted">{k.description}</p>
              <p className="mt-1 text-sm">
                <a className="link" href={k.docUrl} target="_blank" rel="noreferrer noopener">Documentation officielle</a> · Licence : {k.licence}
              </p>
              <p className="mt-2 text-xs text-muted">
                Capacités : {[k.capabilities.collect && 'collecte', k.capabilities.incremental && 'synchronisation incrémentale', k.capabilities.lookup && 'consultation par SIREN', k.capabilities.enrich && 'enrichissement'].filter(Boolean).join(', ')}
                {k.capabilities.events.length > 0 && ` · événements : ${k.capabilities.events.map(eventLabel).join(', ')}`} · {k.maxPageSize} résultats par page au plus
              </p>
              {k.compliance.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-xs text-amber-900">
                  {k.compliance.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              )}
              {row && (
                <dl className="mt-3 grid gap-1 text-xs sm:grid-cols-2">
                  <div>Dernier succès : {fmt(row.lastSuccessAt)}</div>
                  <div>
                    Dernière erreur : {fmt(row.lastErrorAt)}
                    {row.lastError && <span className="text-err"> — {row.lastError}</span>}
                  </div>
                  <div>
                    Dernier test : {fmt(row.lastTestAt)}
                    {row.lastTestMessage && <span className={row.lastTestOk ? 'text-ok' : 'text-err'}> — {row.lastTestMessage}</span>}
                  </div>
                  <div>
                    30 derniers jours : {u?.requests ?? 0} requêtes, {u?.errors ?? 0} erreurs · total {row.requestCount} requêtes, {row.resultCount} résultats
                  </div>
                  {row.quota && Object.keys(row.quota).length > 0 && <div className="sm:col-span-2">Quota signalé : {Object.entries(row.quota).map(([a, b]) => `${a} = ${b}`).join(', ')}</div>}
                </dl>
              )}
              <ActionForm action={saveSourceAction.bind(null, k.key)} className="mt-4 grid gap-3 text-sm">
                <label className="flex items-center gap-2 font-semibold">
                  <input type="checkbox" name="enabled" defaultChecked={row?.enabled} /> Source active
                </label>
                {k.credentialFields.length > 0 && (
                  <fieldset className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-2">
                    <legend className="px-1 text-xs font-bold text-muted">Identifiants (laisser vide pour conserver)</legend>
                    {k.credentialFields.map((f) => (
                      <label key={f.key} className="grid gap-1">
                        <span className="field-label">
                          {f.label}
                          {f.required && ' *'} {stored[f.key] ? <span className="text-xs font-normal text-ok">(enregistré)</span> : null}
                        </span>
                        <input name={`cred_${f.key}`} type={f.secret ? 'password' : 'text'} autoComplete="off" className="field-input" />
                        {f.help && <span className="text-xs text-muted">{f.help}</span>}
                        {stored[f.key] && (
                          <span className="flex items-center gap-1 text-xs">
                            <input type="checkbox" name={`clear_${f.key}`} /> Effacer
                          </span>
                        )}
                      </label>
                    ))}
                  </fieldset>
                )}
                {k.configFields.length > 0 && (
                  <fieldset className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-2">
                    <legend className="px-1 text-xs font-bold text-muted">Configuration</legend>
                    {k.configFields.map((f) => (
                      <label key={f.key} className="grid gap-1">
                        <span className="field-label">{f.label}</span>
                        <input name={`config_${f.key}`} type={f.type === 'number' ? 'number' : f.type === 'url' ? 'url' : 'text'} defaultValue={row?.config[f.key] !== undefined ? String(row.config[f.key]) : ''} className="field-input" />
                        {f.help && <span className="text-xs text-muted">{f.help}</span>}
                      </label>
                    ))}
                  </fieldset>
                )}
              </ActionForm>
              {row && (
                <div className="mt-2">
                  <DangerButton action={deleteSourceAction.bind(null, k.key)} label="Supprimer la configuration" confirmLabel="Supprimer configuration et identifiants" />
                </div>
              )}
            </Card>
          );
        })}
        <Card title="Site officiel de l’entreprise (enrichissement)">
          <p className="text-sm text-muted">
            Analyse interne, sans API tierce : lecture des mentions légales et de la page contact du site déclaré ou trouvé, dans le respect du fichier robots.txt, avec un nombre de pages limité (paramètres techniques). Aucune
            recherche de coordonnées privées. Le site n’est retenu comme officiel que s’il est déclaré au RNE ou s’il mentionne le SIREN de l’entreprise.
          </p>
        </Card>
      </div>
    </>
  );
}
