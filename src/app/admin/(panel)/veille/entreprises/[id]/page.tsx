import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireVeille, hasVeille } from '@/lib/veille/server';
import { getCompany, listCampaignsLite, listPriorities } from '@/lib/veille/queries';
import {
  addContactAction,
  createOpportunityAction,
  deleteContactAction,
  enrichNowAction,
  mergeCompaniesAction,
  refreshCompanyAction,
  setContactStatusAction,
  setEnrichmentStateAction,
  updateCompanyAction,
} from '@/lib/veille/actions/companies';
import { CONNECTORS, ENRICHMENT_SOURCES } from '@/lib/veille/connectors/registry';
import { formatPhoneFr } from '@/lib/veille/normalize';
import { CONTACT_KINDS, CONTACT_SCOPES, ENRICHMENT_STATES, EVENT_PROCESSING, TRANSFER_STATUSES, VERIFICATION_STATUSES, eventLabel, label } from '@/lib/veille/types';
import { LEAD_ORIGIN_LABELS, statusLabel } from '@/lib/leads/status';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { MailHistoryCard } from '@/components/admin/emailing/MailHistoryCard';
import { Badge, Card, Empty, PageHeader, Table, td } from '@/components/admin/ui';

const fmt = (d: Date | null | undefined) => (d ? d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[11rem_1fr] gap-2 py-1 text-sm">
      <dt className="text-muted">{k}</dt>
      <dd>{v ?? '—'}</dd>
    </div>
  );
}

export default async function CompanyPage(props: PageProps<'/admin/veille/entreprises/[id]'>) {
  const user = await requireVeille('veille:read');
  const { id } = await props.params;
  const data = await getCompany(id);
  if (!data) notFound();
  const [canEdit, canRun, canOpp, priorities, campaigns] = await Promise.all([
    hasVeille(user, 'veille:companies'),
    hasVeille(user, 'veille:run'),
    hasVeille(user, 'veille:opportunities'),
    listPriorities(),
    listCampaignsLite(),
  ]);
  const c = data.company;
  const lookups = CONNECTORS.filter((k) => k.capabilities.lookup);

  return (
    <>
      <PageHeader
        title={c.name ?? c.siren}
        back={{ href: '/admin/veille/entreprises', label: 'Entreprises' }}
        description={
          <>
            SIREN <span className="font-mono">{c.siren}</span> · détectée le {fmt(c.firstDetectedAt)} · sources : {c.sources.join(', ') || '—'}
          </>
        }
        actions={canRun ? lookups.map((k) => <RunButton key={k.key} action={refreshCompanyAction.bind(null, c.id, k.key)}>Actualiser ({k.label})</RunButton>) : undefined}
      />

      {c.prospectingOptOut && (
        <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-err">
          Opposition à la prospection : {c.optOutReason ?? 'oui'}. Aucune opportunité ni aucun transfert n’est possible pour cette entreprise.
        </p>
      )}
      {data.existingLeads.length > 0 && (
        <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm">
          Demande(s) existante(s) pour ce SIREN :{' '}
          {data.existingLeads.map((l, i) => (
            <span key={l.id}>
              {i > 0 && ', '}
              <Link className="link font-mono" href={`/admin/demandes/${l.id}`}>{l.reference}</Link> ({LEAD_ORIGIN_LABELS[l.origin]}, {statusLabel(l.status)})
            </span>
          ))}
          . Un transfert rattachera l’opportunité à la demande existante au lieu d’en créer une nouvelle.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Identité">
          <dl>
            <Row k="Dénomination" v={c.name} />
            <Row k="Nom commercial / enseigne" v={[c.commercialName, c.enseigne, c.sigle].filter(Boolean).join(' · ') || null} />
            <Row k="Forme juridique" v={[c.legalFormCode, c.legalFormLabel].filter(Boolean).join(' — ') || null} />
            <Row k="Code NAF" v={c.nafCode ? `${c.nafCode}${c.nafLabel ? ` — ${c.nafLabel}` : ''}${c.nafNomenclature ? ` (${c.nafNomenclature})` : ''}` : null} />
            <Row k="Activité déclarée" v={c.mainActivity} />
            <Row k="Création" v={c.creationDate} />
            <Row k="Immatriculation" v={c.registrationDate} />
            <Row k="Début d’activité" v={c.activityStartDate} />
            <Row k="État administratif" v={c.adminStatus === 'A' ? 'Active' : c.adminStatus === 'C' ? 'Cessée' : c.adminStatus} />
            <Row k="Siège" v={[c.address, [c.postalCode, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || null} />
            <Row k="Tranche d’effectif" v={c.workforceRange} />
            <Row k="Capital" v={c.capitalAmount ? `${Number(c.capitalAmount).toLocaleString('fr-FR')} ${c.capitalCurrency ?? ''}` : null} />
            <Row k="Diffusion" v={c.diffusionStatus} />
            <Row k="Dernière synchronisation" v={fmt(c.lastSyncedAt)} />
          </dl>
        </Card>

        <Card title="Qualification et suivi">
          <dl className="mb-3">
            <Row k="Score" v={c.score === null ? 'Non calculé (aucun critère actif)' : `${c.score}${c.scoreManual ? ' (saisi manuellement)' : ''}`} />
            <Row k="Qualification" v={c.qualificationStatus} />
            <Row k="Priorité" v={priorities.find((p) => p.id === c.priorityId)?.label} />
            <Row k="Enrichissement" v={label(ENRICHMENT_STATES, c.enrichmentStatus)} />
          </dl>
          {canEdit && (
            <ActionForm action={updateCompanyAction.bind(null, c.id)} className="grid gap-2 text-sm">
              <div className="grid gap-2 sm:grid-cols-3">
                <label className="grid gap-1">
                  <span className="field-label">Score manuel</span>
                  <input name="score" defaultValue={c.scoreManual ? String(c.score ?? '') : ''} placeholder="vide = calculé" className="field-input" />
                </label>
                <label className="grid gap-1">
                  <span className="field-label">Priorité (si score manuel)</span>
                  <select name="priorityId" defaultValue={c.priorityId ?? ''} className="field-input">
                    <option value="">—</option>
                    {priorities.map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1">
                  <span className="field-label">Qualification</span>
                  <select name="qualification" defaultValue={c.qualificationStatus} className="field-input">
                    <option value="qualified">Qualifiée</option>
                    <option value="not_qualified">Non qualifiée</option>
                    <option value="unqualified">Non évaluée</option>
                  </select>
                </label>
              </div>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="prospectingOptOut" defaultChecked={c.prospectingOptOut} /> Opposition à la prospection
              </label>
              <input name="optOutReason" defaultValue={c.optOutReason ?? ''} placeholder="Motif de l’opposition" className="field-input" />
              <label className="grid gap-1">
                <span className="field-label">Notes</span>
                <textarea name="notes" rows={4} defaultValue={c.notes} className="field-input" />
              </label>
            </ActionForm>
          )}
        </Card>
      </div>

      <Card title="Coordonnées professionnelles" className="mt-6">
        {data.contacts.length === 0 ? (
          <Empty>Aucune coordonnée trouvée. Aucune valeur n’est déduite ou inventée.</Empty>
        ) : (
          <Table head={['Type', 'Valeur', 'Portée', 'Source', 'Confiance', 'Statut', '']}>
            {data.contacts.map((k) => (
              <tr key={k.id}>
                <td className={td}>{label(CONTACT_KINDS, k.kind)}</td>
                <td className={`${td} break-all`}>
                  {k.kind === 'phone' ? formatPhoneFr(k.normalizedValue) : k.kind === 'email' ? k.normalizedValue : <a className="link" href={k.normalizedValue} target="_blank" rel="noreferrer noopener">{k.value}</a>}
                  {k.contactLabel && <div className="text-xs text-muted">{k.contactLabel}</div>}
                </td>
                <td className={td}>{label(CONTACT_SCOPES, k.scope)}</td>
                <td className={`${td} text-xs`}>
                  {k.sourceKey}
                  {k.sourceUrl && (
                    <div>
                      <a className="link break-all" href={k.sourceUrl} target="_blank" rel="noreferrer noopener">page source</a>
                    </div>
                  )}
                  <div className="text-muted">{fmt(k.discoveredAt)}</div>
                </td>
                <td className={td}>{k.confidence ?? '—'}</td>
                <td className={td}>
                  <Badge tone={k.verificationStatus === 'invalid' ? 'bg-red-100 text-red-800' : k.verificationStatus === 'verified' || k.verificationStatus === 'manual' ? 'bg-emerald-100 text-emerald-800' : undefined}>
                    {label(VERIFICATION_STATUSES, k.verificationStatus)}
                  </Badge>
                </td>
                <td className={`${td} whitespace-nowrap`}>
                  {canEdit && (
                    <>
                      <RunButton action={setContactStatusAction.bind(null, k.id, 'verified')}>Vérifiée</RunButton>{' '}
                      <RunButton action={setContactStatusAction.bind(null, k.id, 'invalid')}>Invalide</RunButton>{' '}
                      <DangerButton action={deleteContactAction.bind(null, k.id)} />
                    </>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
        {canEdit && (
          <ActionForm action={addContactAction.bind(null, c.id)} resetOnSuccess inlineSubmit submitLabel="Ajouter" className="mt-4 grid gap-2 text-sm sm:grid-cols-6">
            <select name="kind" required className="field-input" aria-label="Type">
              {CONTACT_KINDS.map((k) => (
                <option key={k.value} value={k.value}>{k.label}</option>
              ))}
            </select>
            <input name="value" required placeholder="Valeur" className="field-input sm:col-span-2" aria-label="Valeur" />
            <select name="scope" className="field-input" aria-label="Portée">
              {CONTACT_SCOPES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
            <input name="sourceUrl" placeholder="Page source (facultatif)" className="field-input" aria-label="Page source" />
          </ActionForm>
        )}
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title={`Établissements (${data.establishments.length})`}>
          {data.establishments.length === 0 ? (
            <Empty>Aucun établissement connu.</Empty>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {data.establishments.map((e) => (
                <li key={e.id} className="py-2">
                  <span className="font-mono">{e.siret}</span> {e.isHead && <Badge>Siège</Badge>} {e.adminStatus === 'F' || e.adminStatus === 'C' ? <Badge tone="bg-slate-200 text-slate-600">Fermé</Badge> : null}
                  <div className="text-muted">{[e.enseigne ?? e.name, e.address, [e.postalCode, e.city].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Dirigeants">
          {data.people.length === 0 ? (
            <Empty>Aucun dirigeant connu.</Empty>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {data.people.map(({ p, m }) => (
                <li key={m.id} className="py-2">
                  <strong>{p.denomination ?? [p.firstNames, p.lastName].filter(Boolean).join(' ')}</strong> {m.role && <span className="text-muted">— {m.role}</span>}
                  <div className="text-xs text-muted">
                    {m.status === 'current' ? 'En fonction' : m.status === 'ended' ? `Fin ${m.endDate ?? ''}` : 'Statut inconnu'} · source {m.sourceKey}
                    {p.prospectingOptOut && ' · opposition à la prospection'}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-muted">Données d’identité réservées à la qualification interne : elles ne sont transférées ou exportées que si les paramètres de conformité l’autorisent.</p>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Opportunités">
          {data.opportunities.length === 0 ? (
            <p className="text-sm text-muted">Aucune opportunité.</p>
          ) : (
            <ul className="grid gap-1 text-sm">
              {data.opportunities.map(({ o, status }) => (
                <li key={o.id}>
                  <Link className="link font-mono" href={`/admin/veille/opportunites/${o.id}`}>{o.reference}</Link> · {status ?? 'Sans statut'} · {label(TRANSFER_STATUSES, o.transferStatus)}
                </li>
              ))}
            </ul>
          )}
          {canOpp && !c.prospectingOptOut && (
            <ActionForm action={createOpportunityAction.bind(null, c.id)} inlineSubmit submitLabel="Créer une opportunité" className="mt-3 grid gap-2 text-sm">
              <select name="eventId" className="field-input" aria-label="Événement">
                <option value="">Sans événement</option>
                {data.events.map((e) => (
                  <option key={e.id} value={e.id}>{eventLabel(e.type)} — {e.effectiveDate ?? e.publicationDate ?? fmt(e.detectedAt)}</option>
                ))}
              </select>
              <select name="campaignId" className="field-input" aria-label="Campagne">
                <option value="">Sans campagne</option>
                {campaigns.map((x) => (
                  <option key={x.id} value={x.id}>{x.name}</option>
                ))}
              </select>
            </ActionForm>
          )}
        </Card>

        <Card title="Enrichissement">
          {data.enrichment ? (
            <dl className="mb-2">
              <Row k="État" v={label(ENRICHMENT_STATES, data.enrichment.status)} />
              <Row k="Tentatives" v={`${data.enrichment.attempts} / ${data.enrichment.plan.maxAttempts}`} />
              <Row k="Prochaine tentative" v={fmt(data.enrichment.nextAttemptAt)} />
              <Row k="Recherché" v={data.enrichment.plan.targets.map((t) => label(CONTACT_KINDS, t)).join(', ')} />
            </dl>
          ) : (
            <p className="mb-2 text-sm text-muted">Aucun enrichissement programmé.</p>
          )}
          {canRun && (
            <>
              {data.enrichment && (
                <div className="mb-3 flex flex-wrap gap-2">
                  {data.enrichment.status !== 'paused' && <RunButton action={setEnrichmentStateAction.bind(null, c.id, 'paused')}>Suspendre</RunButton>}
                  {data.enrichment.status === 'paused' && <RunButton action={setEnrichmentStateAction.bind(null, c.id, 'scheduled')}>Reprendre</RunButton>}
                  <RunButton action={setEnrichmentStateAction.bind(null, c.id, 'cancelled')}>Annuler</RunButton>
                </div>
              )}
              <ActionForm action={enrichNowAction.bind(null, c.id)} inlineSubmit submitLabel="Enrichir maintenant" className="grid gap-2 text-sm">
                <p className="text-xs text-muted">Sans sélection, le plan existant est réutilisé.</p>
                <div className="flex flex-wrap gap-3">
                  {ENRICHMENT_SOURCES.map((s) => (
                    <label key={s.key} className="flex items-center gap-1">
                      <input type="checkbox" name="sources" value={s.key} /> {s.label}
                    </label>
                  ))}
                </div>
                <div className="flex flex-wrap gap-3">
                  {CONTACT_KINDS.map((k) => (
                    <label key={k.value} className="flex items-center gap-1">
                      <input type="checkbox" name="targets" value={k.value} /> {k.label}
                    </label>
                  ))}
                </div>
              </ActionForm>
            </>
          )}
          {data.attempts.length > 0 && (
            <ul className="mt-3 grid gap-1 text-xs">
              {data.attempts.map((a) => (
                <li key={a.id}>
                  #{a.attemptNumber} · {a.sourceKey} · {a.status} · {fmt(a.startedAt)}
                  {a.error && <span className="text-err"> · {a.error}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-6">
        <MailHistoryCard veilleCompanyId={c.id} />
      </div>

      <Card title="Événements" className="mt-6">
        {data.events.length === 0 ? (
          <Empty>Aucun événement.</Empty>
        ) : (
          <Table head={['Événement', 'Date d’effet', 'Publication', 'Source', 'Traitement']}>
            {data.events.map((e) => (
              <tr key={e.id}>
                <td className={td}>
                  <strong>{eventLabel(e.type)}</strong>
                  {e.summary && <div className="text-xs text-muted">{e.summary}</div>}
                </td>
                <td className={td}>{e.effectiveDate ?? '—'}</td>
                <td className={td}>{e.publicationDate ?? '—'}</td>
                <td className={`${td} text-xs`}>
                  {e.sourceUrl ? (
                    <a className="link" href={e.sourceUrl} target="_blank" rel="noreferrer noopener">{e.sourceKey}</a>
                  ) : (
                    e.sourceKey
                  )}
                </td>
                <td className={td}>{label(EVENT_PROCESSING, e.processingStatus)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Campagnes">
          {data.campaigns.length === 0 ? (
            <p className="text-sm text-muted">Aucune campagne.</p>
          ) : (
            <ul className="grid gap-1 text-sm">
              {data.campaigns.map((x) => (
                <li key={x.id}>
                  <Link className="link" href={`/admin/veille/campagnes/${x.id}`}>{x.name}</Link> · depuis le {x.first.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })}
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <ActionForm action={mergeCompaniesAction.bind(null, c.id)} inlineSubmit submitLabel="Fusionner dans cette fiche" className="mt-4 grid gap-2 text-sm">
              <label className="grid gap-1">
                <span className="field-label">Fusion manuelle : SIREN de la fiche en double</span>
                <input name="duplicateSiren" inputMode="numeric" className="field-input" />
              </label>
            </ActionForm>
          )}
        </Card>
        <Card title="Historique des modifications">
          {data.history.length === 0 ? (
            <p className="text-sm text-muted">Aucune modification enregistrée.</p>
          ) : (
            <ul className="grid max-h-80 gap-1 overflow-y-auto text-xs">
              {data.history.map((h) => (
                <li key={h.id}>
                  <span className="text-muted">{fmt(h.changedAt)}</span> · <strong>{h.field}</strong> : {h.oldValue ?? '∅'} → {h.newValue ?? '∅'} <span className="text-muted">({h.sourceKey})</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
