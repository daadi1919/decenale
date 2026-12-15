import Link from 'next/link';
import { requireVeille, hasVeille } from '@/lib/veille/server';
import { listEnrichment, PAGE_SIZE } from '@/lib/veille/queries';
import { setEnrichmentStateAction } from '@/lib/veille/actions/companies';
import { CONTACT_KINDS, ENRICHMENT_STATES, label } from '@/lib/veille/types';
import { RunButton } from '@/components/admin/veille/parts';
import { Card, Empty, PageHeader, Table, td } from '@/components/admin/ui';

const fmt = (d: Date | null) => (d ? d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

export default async function EnrichmentPage(props: PageProps<'/admin/veille/enrichissement'>) {
  const user = await requireVeille('veille:read');
  const sp = await props.searchParams;
  const [{ rows, total, byStatus, page, status }, canRun] = await Promise.all([listEnrichment(sp), hasVeille(user, 'veille:run')]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const qs = (p: number) => `?${new URLSearchParams({ ...(status ? { statut: status } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;

  return (
    <>
      <PageHeader
        title="Enrichissement"
        description="Recherche planifiée de coordonnées professionnelles (noms de domaine déclarés au RNE, mentions légales et page contact du site officiel). Les plans se définissent dans chaque campagne."
      />
      <Card className="mb-6">
        <ul className="flex flex-wrap gap-4 text-sm">
          <li>
            <Link className={`link ${!status ? 'font-bold' : ''}`} href="/admin/veille/enrichissement">Tous</Link>
          </li>
          {ENRICHMENT_STATES.map((s) => (
            <li key={s.value}>
              <Link className={`link ${status === s.value ? 'font-bold' : ''}`} href={`/admin/veille/enrichissement?statut=${s.value}`}>
                {s.label} ({byStatus.find((b) => b.status === s.value)?.n ?? 0})
              </Link>
            </li>
          ))}
        </ul>
      </Card>
      {rows.length === 0 ? (
        <Empty>Aucun enrichissement.</Empty>
      ) : (
        <Table head={['Entreprise', 'Campagne', 'Recherché', 'Tentatives', 'Dernière', 'Prochaine', 'État', '']}>
          {rows.map(({ s, company, siren, campaign }) => (
            <tr key={s.companyId}>
              <td className={td}>
                <Link href={`/admin/veille/entreprises/${s.companyId}`} className="font-semibold text-navy hover:underline">{company ?? siren}</Link>
              </td>
              <td className={`${td} text-xs`}>{campaign ?? '—'}</td>
              <td className={`${td} text-xs`}>{s.plan.targets.map((t) => label(CONTACT_KINDS, t)).join(', ')}</td>
              <td className={td}>
                {s.attempts} / {s.plan.maxAttempts}
              </td>
              <td className={`${td} text-xs`}>{fmt(s.lastAttemptAt)}</td>
              <td className={`${td} text-xs`}>{s.status === 'scheduled' ? fmt(s.nextAttemptAt) : '—'}</td>
              <td className={td}>{label(ENRICHMENT_STATES, s.status)}</td>
              <td className={`${td} whitespace-nowrap`}>
                {canRun && s.status === 'scheduled' && <RunButton action={setEnrichmentStateAction.bind(null, s.companyId, 'paused')}>Suspendre</RunButton>}
                {canRun && (s.status === 'paused' || s.status === 'cancelled') && <RunButton action={setEnrichmentStateAction.bind(null, s.companyId, 'scheduled')}>Relancer</RunButton>}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {pages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-center gap-3 text-sm">
          {page > 1 && <Link className="link" href={`/admin/veille/enrichissement${qs(page - 1)}`}>← Précédent</Link>}
          <span className="text-muted">Page {page} / {pages}</span>
          {page < pages && <Link className="link" href={`/admin/veille/enrichissement${qs(page + 1)}`}>Suivant →</Link>}
        </nav>
      )}
    </>
  );
}
