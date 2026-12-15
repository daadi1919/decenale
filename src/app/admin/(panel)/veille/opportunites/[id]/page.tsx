import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireVeille, hasVeille } from '@/lib/veille/server';
import { getOpportunity, listPriorities, listStatuses } from '@/lib/veille/queries';
import { deleteOpportunityAction, transferOpportunityAction, updateOpportunityAction } from '@/lib/veille/actions/opportunities';
import { TRANSFER_STATUSES, eventLabel, label } from '@/lib/veille/types';
import { LEAD_ORIGIN_LABELS } from '@/lib/leads/status';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Card, PageHeader } from '@/components/admin/ui';

export default async function OpportunityPage(props: PageProps<'/admin/veille/opportunites/[id]'>) {
  const user = await requireVeille('veille:read');
  const { id } = await props.params;
  const row = await getOpportunity(id);
  if (!row) notFound();
  const [statuses, priorities, canEdit, canTransfer] = await Promise.all([listStatuses(), listPriorities(), hasVeille(user, 'veille:opportunities'), hasVeille(user, 'veille:transfer')]);
  const { o, c, e } = row;
  const transferred = o.transferStatus !== 'not_transferred';

  return (
    <>
      <PageHeader
        title={`Opportunité ${o.reference}`}
        back={{ href: '/admin/veille/opportunites', label: 'Opportunités' }}
        description={
          <>
            <Link className="link" href={`/admin/veille/entreprises/${c.id}`}>{c.name ?? c.siren}</Link> · SIREN <span className="font-mono">{c.siren}</span> · créée le {o.createdAt.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}
          </>
        }
        actions={
          <>
            {canTransfer && !transferred && !c.prospectingOptOut && <RunButton action={transferOpportunityAction.bind(null, o.id)} className="btn btn-sm">Transférer vers les demandes</RunButton>}
            {canEdit && <DangerButton action={deleteOpportunityAction.bind(null, o.id)} />}
          </>
        }
      />
      {c.prospectingOptOut && <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-err">Entreprise opposée à la prospection : transfert impossible.</p>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Origine">
          <dl className="grid gap-1 text-sm">
            <div>
              <dt className="inline text-muted">Événement : </dt>
              <dd className="inline">{e ? `${eventLabel(e.type)} (${e.effectiveDate ?? e.publicationDate ?? e.detectedAt.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })})` : 'Création manuelle'}</dd>
            </div>
            {e?.summary && <p className="text-muted">{e.summary}</p>}
            {e?.sourceUrl && (
              <a className="link" href={e.sourceUrl} target="_blank" rel="noreferrer noopener">Voir la publication source</a>
            )}
            <div>
              <dt className="inline text-muted">Campagne : </dt>
              <dd className="inline">{row.campaign ?? '—'}</dd>
            </div>
            <div>
              <dt className="inline text-muted">Score : </dt>
              <dd className="inline">{o.score ?? '—'}</dd>
            </div>
          </dl>
        </Card>
        <Card title="Transfert">
          <p className="text-sm">{label(TRANSFER_STATUSES, o.transferStatus)}</p>
          {row.lead?.id && (
            <p className="mt-1 text-sm">
              Demande : <Link className="link font-mono" href={`/admin/demandes/${row.lead.id}`}>{row.lead.reference}</Link> ({row.lead.origin ? LEAD_ORIGIN_LABELS[row.lead.origin] : ''})
              {o.transferredAt && <> · le {o.transferredAt.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}</>}
            </p>
          )}
          <p className="mt-2 text-xs text-muted">Le prospect est créé avec l’origine « sortant », sans consentement ni formulaire associé, et sans déclencher les notifications des demandes entrantes.</p>
        </Card>
      </div>

      {canEdit && (
        <Card title="Suivi" className="mt-6">
          <ActionForm action={updateOpportunityAction.bind(null, o.id)} className="grid gap-3 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1">
                <span className="field-label">Statut</span>
                <select name="statusId" defaultValue={o.statusId ?? ''} className="field-input">
                  <option value="">Sans statut</option>
                  {statuses.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1">
                <span className="field-label">Priorité</span>
                <select name="priorityId" defaultValue={o.priorityId ?? ''} className="field-input">
                  <option value="">Aucune</option>
                  {priorities.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="grid gap-1">
              <span className="field-label">Notes</span>
              <textarea name="notes" rows={5} defaultValue={o.notes} className="field-input" />
            </label>
          </ActionForm>
        </Card>
      )}
    </>
  );
}
