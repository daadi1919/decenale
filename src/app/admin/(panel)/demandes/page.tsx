import Link from 'next/link';
import { requireUser } from '@/lib/auth/session';
import { listLeads, PAGE_SIZE, parseLeadFilters } from '@/lib/leads/queries';
import { LEAD_ORIGIN_LABELS, LEAD_ORIGIN_TONES, LEAD_STATUSES, LEAD_TYPE_LABELS, statusLabel, statusTone } from '@/lib/leads/status';
import { Badge, Empty, PageHeader, Table, td } from '@/components/admin/ui';

export default async function LeadsPage(props: PageProps<'/admin/demandes'>) {
  await requireUser('leads:read');
  const sp = await props.searchParams;
  const f = parseLeadFilters(sp);
  const { rows, total } = await listLeads(f);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const qs = (patch: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const merged = { statut: f.status, type: f.type, origine: f.origin, q: f.q, page: f.page, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== '' && !(k === 'page' && v === 1)) p.set(k, String(v));
    const s = p.toString();
    return s ? `?${s}` : '';
  };
  const exportQs = qs({ page: undefined });

  return (
    <>
      <PageHeader
        title="Demandes"
        description={`${total} demande${total > 1 ? 's' : ''}`}
        actions={<a href={`/admin/export${exportQs}`} className="btn-secondary btn-sm">Exporter (CSV)</a>}
      />
      <form className="mb-4 flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-white p-3" role="search">
        <label className="grid text-xs font-semibold text-muted">
          Recherche
          <input name="q" defaultValue={f.q} placeholder="Référence, entreprise, nom, e-mail, SIREN…" className="field-input mt-1 min-h-10 w-72 py-2 text-sm" />
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Statut
          <select name="statut" defaultValue={f.status ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
            <option value="">Tous</option>
            {LEAD_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Type
          <select name="type" defaultValue={f.type ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
            <option value="">Tous</option>
            {Object.entries(LEAD_TYPE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Origine
          <select name="origine" defaultValue={f.origin ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
            <option value="">Toutes (entrants et sortants)</option>
            {Object.entries(LEAD_ORIGIN_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <button className="btn btn-sm" type="submit">Filtrer</button>
        {(f.q || f.status || f.type || f.origin) && <Link href="/admin/demandes" className="link text-sm">Réinitialiser</Link>}
      </form>

      {rows.length === 0 ? (
        <Empty>Aucune demande ne correspond.</Empty>
      ) : (
        <Table head={['Reçue le', 'Référence', 'Type', 'Entreprise', 'Contact', 'Métier', 'Statut']}>
          {rows.map((l) => (
            <tr key={l.id} className="hover:bg-mist/60">
              <td className={`${td} whitespace-nowrap text-muted`}>
                {l.createdAt.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}
              </td>
              <td className={td}>
                <Link href={`/admin/demandes/${l.id}`} className="font-mono font-bold text-navy hover:underline">{l.reference}</Link>
                {!l.completedAt && l.type === 'quote' && <span className="ml-1 text-xs text-muted">(partielle)</span>}
              </td>
              <td className={td}>
                {LEAD_TYPE_LABELS[l.type]}
                {l.origin === 'outbound' && <div className="mt-1"><Badge tone={LEAD_ORIGIN_TONES.outbound}>{LEAD_ORIGIN_LABELS.outbound}</Badge></div>}
              </td>
              <td className={td}>{l.anonymizedAt ? <em className="text-muted">anonymisée</em> : l.companyName ?? '—'}</td>
              <td className={td}>
                {[l.firstName, l.lastName].filter(Boolean).join(' ') || '—'}
                {l.phone && <div className="text-xs text-muted">{l.phone}</div>}
              </td>
              <td className={td}>{l.primaryTrade ?? '—'}</td>
              <td className={td}><Badge tone={statusTone(l.status)}>{statusLabel(l.status)}</Badge></td>
            </tr>
          ))}
        </Table>
      )}
      {pages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-center gap-3 text-sm">
          {f.page > 1 && <Link className="link" href={`/admin/demandes${qs({ page: f.page - 1 })}`}>← Précédent</Link>}
          <span className="text-muted">Page {f.page} / {pages}</span>
          {f.page < pages && <Link className="link" href={`/admin/demandes${qs({ page: f.page + 1 })}`}>Suivant →</Link>}
        </nav>
      )}
    </>
  );
}
