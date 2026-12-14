import Link from 'next/link';
import { requireVeille, hasVeille } from '@/lib/veille/server';
import { listCampaignsLite, listOpportunities, listPriorities, listStatuses, PAGE_SIZE, parseOpportunityFilters } from '@/lib/veille/queries';
import { EXPORT_ENTITIES } from '@/lib/veille/export';
import { bulkOpportunitiesAction, moveOpportunityAction } from '@/lib/veille/actions/opportunities';
import { TRANSFER_STATUSES, eventLabel, label } from '@/lib/veille/types';
import { ActionForm } from '@/components/admin/ActionForm';
import { CheckAll, ExportPanel } from '@/components/admin/veille/parts';
import { Kanban } from '@/components/admin/veille/Kanban';
import { Badge, Empty, PageHeader, Table, td } from '@/components/admin/ui';

export default async function OpportunitiesPage(props: PageProps<'/admin/veille/opportunites'>) {
  const user = await requireVeille('veille:read');
  const sp = await props.searchParams;
  const f = parseOpportunityFilters(sp);
  const kanban = f.view === 'kanban';
  const [{ rows, total }, statuses, priorities, campaigns, canEdit, canTransfer, canExport] = await Promise.all([
    listOpportunities(f, kanban),
    listStatuses(),
    listPriorities(),
    listCampaignsLite(),
    hasVeille(user, 'veille:opportunities'),
    hasVeille(user, 'veille:transfer'),
    hasVeille(user, 'veille:export'),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const params = { statut: f.status, priorite: f.priority, campagne: f.campaign, transfert: f.transfer, q: f.q, vue: kanban ? 'kanban' : undefined };
  const qs = (patch: Record<string, string | number | undefined> = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...params, ...patch })) if (v !== undefined && v !== '' && !(k === 'page' && String(v) === '1')) p.set(k, String(v));
    return p.toString();
  };

  return (
    <>
      <PageHeader
        title="Opportunités"
        description="Opportunités commerciales issues de la veille. Le transfert crée un prospect sortant dans les demandes (jamais une demande de devis entrante)."
        actions={
          <>
            <Link className={kanban ? 'btn-secondary btn-sm' : 'btn btn-sm'} href={`/admin/veille/opportunites?${qs({ vue: undefined })}`}>Tableau</Link>
            <Link className={kanban ? 'btn btn-sm' : 'btn-secondary btn-sm'} href={`/admin/veille/opportunites?${qs({ vue: 'kanban' })}`}>Kanban</Link>
            {canExport && <ExportPanel entity="opportunites" columns={EXPORT_ENTITIES.opportunites.columns} query={qs({ vue: undefined })} />}
          </>
        }
      />
      <form className="mb-4 flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-white p-3" role="search">
        {kanban && <input type="hidden" name="vue" value="kanban" />}
        <label className="grid text-xs font-semibold text-muted">
          Recherche
          <input name="q" defaultValue={f.q} placeholder="Entreprise, SIREN, référence" className="field-input mt-1 min-h-10 w-56 py-2 text-sm" />
        </label>
        {!kanban && (
          <label className="grid text-xs font-semibold text-muted">
            Statut
            <select name="statut" defaultValue={f.status ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
              <option value="">Tous</option>
              <option value="aucun">Sans statut</option>
              {statuses.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </label>
        )}
        <label className="grid text-xs font-semibold text-muted">
          Priorité
          <select name="priorite" defaultValue={f.priority ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
            <option value="">Toutes</option>
            {priorities.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Campagne
          <select name="campagne" defaultValue={f.campaign ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
            <option value="">Toutes</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Transfert
          <select name="transfert" defaultValue={f.transfer ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
            <option value="">Tous</option>
            {TRANSFER_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <button className="btn btn-sm" type="submit">Filtrer</button>
      </form>

      {rows.length === 0 ? (
        <Empty>Aucune opportunité.</Empty>
      ) : kanban ? (
        <>
          {statuses.length === 0 && <p className="mb-3 text-sm text-muted">Aucun statut configuré : créez les colonnes du Kanban dans les paramètres de la veille.</p>}
          {total > rows.length && <p className="mb-3 text-sm text-muted">Affichage des {rows.length} opportunités les plus récentes sur {total} : affinez les filtres.</p>}
          <Kanban
            canEdit={canEdit}
            move={moveOpportunityAction}
            columns={[{ id: null, label: 'Sans statut', color: null }, ...statuses.map((s) => ({ id: s.id, label: s.label, color: s.color }))]}
            cards={rows.map((r) => ({
              id: r.o.id,
              reference: r.o.reference,
              company: r.company,
              siren: r.siren,
              statusId: r.o.statusId,
              priority: r.priority,
              priorityColor: r.priorityColor,
              score: r.o.score,
              event: r.eventType ? eventLabel(r.eventType) : null,
              transferred: r.o.transferStatus !== 'not_transferred',
            }))}
          />
        </>
      ) : (
        <ActionForm action={bulkOpportunitiesAction} inlineSubmit submitLabel="Appliquer à la sélection" className="grid gap-3">
          <div id="opps">
            <Table head={['', 'Référence', 'Entreprise', 'Événement', 'Campagne', 'Score', 'Priorité', 'Statut', 'Transfert']}>
              {rows.map((r) => (
                <tr key={r.o.id} className="hover:bg-mist/60">
                  <td className={td}>
                    <input type="checkbox" name="ids" value={r.o.id} aria-label={`Sélectionner ${r.o.reference}`} />
                  </td>
                  <td className={td}>
                    <Link href={`/admin/veille/opportunites/${r.o.id}`} className="font-mono font-bold text-navy hover:underline">{r.o.reference}</Link>
                  </td>
                  <td className={td}>
                    <Link href={`/admin/veille/entreprises/${r.o.companyId}`} className="hover:underline">{r.company ?? r.siren}</Link>
                    <div className="text-xs text-muted">{r.city ?? ''}</div>
                    {r.optOut && <Badge tone="bg-red-100 text-red-800">Opposition</Badge>}
                  </td>
                  <td className={`${td} text-xs`}>
                    {r.eventType ? eventLabel(r.eventType) : '—'}
                    {r.eventDate && <div className="text-muted">{r.eventDate}</div>}
                  </td>
                  <td className={`${td} text-xs`}>{r.campaign ?? '—'}</td>
                  <td className={td}>{r.o.score ?? '—'}</td>
                  <td className={td}>{r.priority ? <span className="rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: r.priorityColor ?? '#e2e8f0' }}>{r.priority}</span> : '—'}</td>
                  <td className={td}>{r.status ?? 'Sans statut'}</td>
                  <td className={`${td} text-xs`}>
                    {label(TRANSFER_STATUSES, r.o.transferStatus)}
                    {r.leadRef && <div className="font-mono">{r.leadRef}</div>}
                  </td>
                </tr>
              ))}
            </Table>
          </div>
          <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-white p-3 text-sm">
            <label className="flex items-center gap-2 self-center">
              <CheckAll name="ids" formId="opps" /> Tout sélectionner
            </label>
            <label className="grid text-xs font-semibold text-muted">
              Action groupée
              <select name="op" className="field-input mt-1 min-h-10 py-2 text-sm" required defaultValue="">
                <option value="" disabled>Choisir…</option>
                {canEdit && <option value="status">Changer le statut</option>}
                {canEdit && <option value="priority">Changer la priorité</option>}
                {canTransfer && <option value="transfer">Transférer vers les demandes</option>}
              </select>
            </label>
            <label className="grid text-xs font-semibold text-muted">
              Statut
              <select name="bulkStatusId" className="field-input mt-1 min-h-10 py-2 text-sm" defaultValue="">
                <option value="">Sans statut</option>
                {statuses.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </label>
            <label className="grid text-xs font-semibold text-muted">
              Priorité
              <select name="bulkPriorityId" className="field-input mt-1 min-h-10 py-2 text-sm" defaultValue="">
                <option value="">Aucune</option>
                {priorities.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </label>
          </div>
        </ActionForm>
      )}
      {!kanban && pages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-center gap-3 text-sm">
          {f.page > 1 && <Link className="link" href={`/admin/veille/opportunites?${qs({ page: f.page - 1 })}`}>← Précédent</Link>}
          <span className="text-muted">Page {f.page} / {pages}</span>
          {f.page < pages && <Link className="link" href={`/admin/veille/opportunites?${qs({ page: f.page + 1 })}`}>Suivant →</Link>}
        </nav>
      )}
    </>
  );
}
