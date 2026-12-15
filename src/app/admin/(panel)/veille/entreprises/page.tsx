import Link from 'next/link';
import { getVeilleSettings, requireVeille, hasVeille } from '@/lib/veille/server';
import { listCampaignsLite, listCompanies, PAGE_SIZE, parseCompanyFilters } from '@/lib/veille/queries';
import { EXPORT_ENTITIES } from '@/lib/veille/export';
import { ENRICHMENT_STATES } from '@/lib/veille/types';
import { ExportPanel } from '@/components/admin/veille/parts';
import { Badge, Empty, PageHeader, Table, td } from '@/components/admin/ui';

const CONTACT_SHORT: Record<string, string> = { phone: 'Tél.', email: 'E-mail', website: 'Site' };

export default async function CompaniesPage(props: PageProps<'/admin/veille/entreprises'>) {
  const user = await requireVeille('veille:read');
  const sp = await props.searchParams;
  const f = parseCompanyFilters(sp);
  const [{ rows, total }, campaigns, canExport, settings] = await Promise.all([listCompanies(f), listCampaignsLite(), hasVeille(user, 'veille:export'), getVeilleSettings()]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const params = { q: f.q, naf: f.naf, dept: f.dept, campagne: f.campaign, enrichissement: f.enrichment, qualification: f.qualification, opposition: f.optout, coordonnees: f.contact };
  const qs = (page?: number) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
    if (page && page > 1) p.set('page', String(page));
    return p.toString();
  };
  const columns = EXPORT_ENTITIES.entreprises.columns.filter((c) => !c.personal || settings.compliance.officersInExports);

  return (
    <>
      <PageHeader
        title="Entreprises"
        description={`${total.toLocaleString('fr-FR')} entreprise${total > 1 ? 's' : ''} détectée${total > 1 ? 's' : ''} par la veille (dédoublonnées par SIREN).`}
        actions={canExport ? <ExportPanel entity="entreprises" columns={columns} query={qs()} /> : undefined}
      />
      <form className="mb-4 flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-white p-3" role="search">
        <label className="grid text-xs font-semibold text-muted">
          Recherche
          <input name="q" defaultValue={f.q} placeholder="Nom, SIREN, commune…" className="field-input mt-1 min-h-10 w-60 py-2 text-sm" />
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Code NAF (début)
          <input name="naf" defaultValue={f.naf} className="field-input mt-1 min-h-10 w-28 py-2 text-sm" />
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Département
          <input name="dept" defaultValue={f.dept} className="field-input mt-1 min-h-10 w-20 py-2 text-sm" />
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
          Enrichissement
          <select name="enrichissement" defaultValue={f.enrichment ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
            <option value="">Tous</option>
            <option value="none">Non programmé</option>
            {ENRICHMENT_STATES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Qualification
          <select name="qualification" defaultValue={f.qualification ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
            <option value="">Toutes</option>
            <option value="qualified">Qualifiée</option>
            <option value="not_qualified">Non qualifiée</option>
            <option value="unqualified">Non évaluée</option>
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Coordonnée trouvée
          <select name="coordonnees" defaultValue={f.contact ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
            <option value="">Indifférent</option>
            <option value="phone">Téléphone</option>
            <option value="email">E-mail</option>
            <option value="website">Site internet</option>
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Opposition
          <select name="opposition" defaultValue={f.optout ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
            <option value="">Indifférent</option>
            <option value="non">Prospectables</option>
            <option value="oui">Opposées à la prospection</option>
          </select>
        </label>
        <button className="btn btn-sm" type="submit">Filtrer</button>
        {qs() && <Link href="/admin/veille/entreprises" className="link text-sm">Réinitialiser</Link>}
      </form>

      {rows.length === 0 ? (
        <Empty>Aucune entreprise ne correspond.</Empty>
      ) : (
        <Table head={['Entreprise', 'NAF', 'Localisation', 'Création', 'Coordonnées', 'Score', 'Détectée le']}>
          {rows.map(({ c, priority, priorityColor, contacts }) => (
            <tr key={c.id} className="hover:bg-mist/60">
              <td className={td}>
                <Link href={`/admin/veille/entreprises/${c.id}`} className="font-bold text-navy hover:underline">{c.name ?? c.siren}</Link>
                <div className="font-mono text-xs text-muted">{c.siren}</div>
                {c.prospectingOptOut && <Badge tone="bg-red-100 text-red-800">Opposition</Badge>}
              </td>
              <td className={`${td} font-mono text-xs`}>{c.nafCode ?? '—'}</td>
              <td className={td}>
                {c.city ?? '—'}
                {c.department && <span className="text-xs text-muted"> ({c.department})</span>}
              </td>
              <td className={`${td} text-xs`}>{c.creationDate ?? '—'}</td>
              <td className={`${td} text-xs`}>{(contacts ?? []).filter((k) => CONTACT_SHORT[k]).map((k) => CONTACT_SHORT[k]).join(', ') || '—'}</td>
              <td className={td}>
                {c.score ?? '—'}
                {priority && (
                  <div>
                    <span className="rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: priorityColor ?? '#e2e8f0' }}>{priority}</span>
                  </div>
                )}
              </td>
              <td className={`${td} text-xs text-muted`}>{c.firstDetectedAt.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })}</td>
            </tr>
          ))}
        </Table>
      )}
      {pages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-center gap-3 text-sm">
          {f.page > 1 && <Link className="link" href={`/admin/veille/entreprises?${qs(f.page - 1)}`}>← Précédent</Link>}
          <span className="text-muted">Page {f.page} / {pages}</span>
          {f.page < pages && <Link className="link" href={`/admin/veille/entreprises?${qs(f.page + 1)}`}>Suivant →</Link>}
        </nav>
      )}
    </>
  );
}
