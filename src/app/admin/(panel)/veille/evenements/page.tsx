import Link from 'next/link';
import { requireVeille, hasVeille } from '@/lib/veille/server';
import { listCampaignsLite, listEvents, PAGE_SIZE, parseEventFilters } from '@/lib/veille/queries';
import { EXPORT_ENTITIES } from '@/lib/veille/export';
import { CONNECTORS } from '@/lib/veille/connectors/registry';
import { EVENT_PROCESSING, EVENT_TYPES, eventLabel, label } from '@/lib/veille/types';
import { ExportPanel } from '@/components/admin/veille/parts';
import { Badge, Empty, PageHeader, Table, td } from '@/components/admin/ui';

export default async function EventsPage(props: PageProps<'/admin/veille/evenements'>) {
  const user = await requireVeille('veille:read');
  const sp = await props.searchParams;
  const f = parseEventFilters(sp);
  const [{ rows, total }, campaigns, canExport] = await Promise.all([listEvents(f), listCampaignsLite(), hasVeille(user, 'veille:export')]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const params = { type: f.type, source: f.source, campagne: f.campaign, statut: f.status, du: f.from, au: f.to, q: f.q };
  const qs = (page?: number) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
    if (page && page > 1) p.set('page', String(page));
    return p.toString();
  };

  return (
    <>
      <PageHeader
        title="Événements"
        description={`${total.toLocaleString('fr-FR')} événement${total > 1 ? 's' : ''} détecté${total > 1 ? 's' : ''}, avec leur source et leur date.`}
        actions={canExport ? <ExportPanel entity="evenements" columns={EXPORT_ENTITIES.evenements.columns} query={qs()} /> : undefined}
      />
      <form className="mb-4 flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-white p-3" role="search">
        <label className="grid text-xs font-semibold text-muted">
          Entreprise ou SIREN
          <input name="q" defaultValue={f.q} className="field-input mt-1 min-h-10 w-52 py-2 text-sm" />
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Type
          <select name="type" defaultValue={f.type ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
            <option value="">Tous</option>
            {EVENT_TYPES.map((e) => (
              <option key={e.value} value={e.value}>{e.label}</option>
            ))}
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Source
          <select name="source" defaultValue={f.source ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
            <option value="">Toutes</option>
            {CONNECTORS.map((k) => (
              <option key={k.key} value={k.key}>{k.label}</option>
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
          Traitement
          <select name="statut" defaultValue={f.status ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
            <option value="">Tous</option>
            {EVENT_PROCESSING.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Détecté du
          <input type="date" name="du" defaultValue={f.from} className="field-input mt-1 min-h-10 py-2 text-sm" />
        </label>
        <label className="grid text-xs font-semibold text-muted">
          au
          <input type="date" name="au" defaultValue={f.to} className="field-input mt-1 min-h-10 py-2 text-sm" />
        </label>
        <button className="btn btn-sm" type="submit">Filtrer</button>
        {qs() && <Link href="/admin/veille/evenements" className="link text-sm">Réinitialiser</Link>}
      </form>
      {rows.length === 0 ? (
        <Empty>Aucun événement ne correspond.</Empty>
      ) : (
        <Table head={['Détecté le', 'Événement', 'Entreprise', 'Date d’effet', 'Source', 'Traitement']}>
          {rows.map(({ e, company, siren, optOut }) => (
            <tr key={e.id} className="hover:bg-mist/60">
              <td className={`${td} whitespace-nowrap text-xs text-muted`}>{e.detectedAt.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
              <td className={td}>
                <strong>{eventLabel(e.type)}</strong>
                {e.summary && <div className="text-xs text-muted">{e.summary}</div>}
              </td>
              <td className={td}>
                <Link href={`/admin/veille/entreprises/${e.companyId}`} className="font-semibold text-navy hover:underline">{company ?? siren}</Link>
                <div className="font-mono text-xs text-muted">{siren}</div>
                {optOut && <Badge tone="bg-red-100 text-red-800">Opposition</Badge>}
              </td>
              <td className={`${td} text-xs`}>{e.effectiveDate ?? e.publicationDate ?? '—'}</td>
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
      {pages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-center gap-3 text-sm">
          {f.page > 1 && <Link className="link" href={`/admin/veille/evenements?${qs(f.page - 1)}`}>← Précédent</Link>}
          <span className="text-muted">Page {f.page} / {pages}</span>
          {f.page < pages && <Link className="link" href={`/admin/veille/evenements?${qs(f.page + 1)}`}>Suivant →</Link>}
        </nav>
      )}
    </>
  );
}
