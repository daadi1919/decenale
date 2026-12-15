import Link from 'next/link';
import { requireVeille } from '@/lib/veille/server';
import { correspondencesFor, listNomenclatures, listWatchedNaf, searchNafCodes } from '@/lib/veille/queries';
import { deleteNomenclatureAction, importNafAction, toggleWatchedAction, unwatchAction, watchNafAction } from '@/lib/veille/actions/naf';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Badge, Card, Empty, PageHeader, Table, td } from '@/components/admin/ui';

export default async function NafPage(props: PageProps<'/admin/veille/naf'>) {
  await requireVeille('veille:naf');
  const sp = await props.searchParams;
  const [nomenclatures, watched, search] = await Promise.all([listNomenclatures(), listWatchedNaf(), searchNafCodes(sp)]);
  const corr = await correspondencesFor(watched.map((w) => w.codeId));
  const pages = Math.max(1, Math.ceil(search.total / 50));
  const qs = (page: number) => {
    const p = new URLSearchParams();
    if (search.q) p.set('q', search.q);
    if (search.nomenclature) p.set('nomenclature', search.nomenclature);
    if (page > 1) p.set('page', String(page));
    return p.toString() ? `?${p}` : '';
  };

  return (
    <>
      <PageHeader title="Codes NAF" description="Nomenclatures importées depuis les fichiers officiels, codes surveillés et correspondances entre versions. Aucun code n’est prédéfini." />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Importer une nomenclature">
          <ActionForm action={importNafAction} submitLabel="Importer" resetOnSuccess className="grid gap-3 text-sm">
            <p className="text-muted">
              Fichier CSV ou XLSX (4 Mo au plus par téléversement) ou URL https du fichier officiel (10 Mo au plus). Une liste de codes est importée dans la nomenclature indiquée ; une table de correspondance de l’INSEE est détectée
              automatiquement et crée les deux versions avec leurs liens.
            </p>
            <label className="grid gap-1">
              <span className="field-label">Fichier</span>
              <input type="file" name="file" accept=".csv,.xlsx,.txt" className="text-sm" />
            </label>
            <label className="grid gap-1">
              <span className="field-label">ou URL du fichier officiel</span>
              <input type="url" name="url" placeholder="https://www.insee.fr/…" className="field-input" />
            </label>
            <fieldset className="grid gap-2 rounded-xl border border-line p-3">
              <legend className="px-1 text-xs font-bold text-muted">Liste de codes</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <input name="key" placeholder="Identifiant (ex. naf-rev2)" className="field-input" />
                <input name="label" placeholder="Libellé" className="field-input" />
              </div>
            </fieldset>
            <fieldset className="grid gap-2 rounded-xl border border-line p-3">
              <legend className="px-1 text-xs font-bold text-muted">Table de correspondance</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <input name="fromKey" placeholder="Identifiant de la version source" className="field-input" />
                <input name="fromLabel" placeholder="Libellé de la version source" className="field-input" />
                <input name="toKey" placeholder="Identifiant de la version cible" className="field-input" />
                <input name="toLabel" placeholder="Libellé de la version cible" className="field-input" />
              </div>
            </fieldset>
          </ActionForm>
        </Card>

        <Card title="Nomenclatures">
          {nomenclatures.length === 0 ? (
            <Empty>Aucune nomenclature importée.</Empty>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {nomenclatures.map(({ n, codes }) => (
                <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <strong>{n.label}</strong> <span className="font-mono text-xs text-muted">{n.key}</span>
                    <span className="block text-xs text-muted">
                      {codes} codes · importée le {n.importedAt?.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }) ?? '—'}
                      {n.sourceUrl && (
                        <>
                          {' '}
                          · <a className="link" href={n.sourceUrl} rel="noreferrer" target="_blank">source</a>
                        </>
                      )}
                    </span>
                  </span>
                  <DangerButton action={deleteNomenclatureAction.bind(null, n.id)} label="Supprimer" confirmLabel="Supprimer la nomenclature et ses codes" />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title={`Codes surveillés (${watched.length})`} className="mt-6">
        {watched.length === 0 ? (
          <Empty>Aucun code surveillé. Recherchez des codes ci-dessous ou saisissez-les.</Empty>
        ) : (
          <Table head={['Code', 'Libellé', 'Nomenclature', 'Correspondances', 'État', '']}>
            {watched.map(({ w, code, label, nomenclatureLabel }) => {
              const links = corr.filter((c) => c.from_code === code || c.to_code === code);
              return (
                <tr key={w.id}>
                  <td className={`${td} font-mono font-bold`}>{code}</td>
                  <td className={td}>{label}</td>
                  <td className={td}>{nomenclatureLabel}</td>
                  <td className={`${td} text-xs text-muted`}>{links.length ? links.map((l) => (l.from_code === code ? `→ ${l.to_code}` : `← ${l.from_code}`)).join(', ') : '—'}</td>
                  <td className={td}>
                    <Badge tone={w.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}>{w.active ? 'Actif' : 'Inactif'}</Badge>
                  </td>
                  <td className={`${td} whitespace-nowrap`}>
                    <RunButton action={toggleWatchedAction.bind(null, w.id, !w.active)}>{w.active ? 'Désactiver' : 'Activer'}</RunButton>{' '}
                    <RunButton action={unwatchAction.bind(null, w.id)}>Retirer</RunButton>
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>

      <Card title="Rechercher et ajouter des codes" className="mt-6">
        <form className="mb-4 flex flex-wrap items-end gap-2" role="search">
          <label className="grid text-xs font-semibold text-muted">
            Code ou libellé
            <input name="q" defaultValue={search.q} className="field-input mt-1 min-h-10 w-64 py-2 text-sm" />
          </label>
          <label className="grid text-xs font-semibold text-muted">
            Nomenclature
            <select name="nomenclature" defaultValue={search.nomenclature ?? ''} className="field-input mt-1 min-h-10 py-2 text-sm">
              <option value="">Toutes</option>
              {nomenclatures.map(({ n }) => (
                <option key={n.id} value={n.id}>{n.label}</option>
              ))}
            </select>
          </label>
          <button className="btn btn-sm" type="submit">Rechercher</button>
        </form>
        {nomenclatures.length === 0 ? (
          <Empty>Importez d’abord une nomenclature.</Empty>
        ) : (
          <ActionForm action={watchNafAction} submitLabel="Surveiller les codes cochés ou saisis" className="grid gap-3 text-sm">
            <div className="grid gap-2 sm:grid-cols-[1fr_2fr]">
              <label className="grid gap-1">
                <span className="field-label">Nomenclature des codes saisis</span>
                <select name="nomenclatureId" required className="field-input" defaultValue={search.nomenclature ?? nomenclatures[0]?.n.id}>
                  {nomenclatures.map(({ n }) => (
                    <option key={n.id} value={n.id}>{n.label}</option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1">
                <span className="field-label">Saisie libre (séparés par des espaces ou virgules)</span>
                <input name="codes" placeholder="ex. 43.21A, 43.22B" className="field-input" />
              </label>
            </div>
            {search.rows.length === 0 ? (
              <p className="text-muted">Aucun code ne correspond.</p>
            ) : (
              <Table head={['', 'Code', 'Libellé', 'Niveau', 'Nomenclature']}>
                {search.rows.map(({ c, nomenclature, watched: w }) => (
                  <tr key={c.id}>
                    <td className={td}>
                      <input type="checkbox" name="codeId" value={c.id} disabled={Boolean(w)} aria-label={`Surveiller ${c.code}`} />
                    </td>
                    <td className={`${td} font-mono`}>{c.code}</td>
                    <td className={td}>
                      {c.label}
                      {w && <span className="ml-2 text-xs font-bold text-ok">surveillé</span>}
                    </td>
                    <td className={td}>{c.level ?? '—'}</td>
                    <td className={`${td} font-mono text-xs`}>{nomenclature}</td>
                  </tr>
                ))}
              </Table>
            )}
            {pages > 1 && (
              <nav aria-label="Pagination" className="flex items-center justify-center gap-3">
                {search.page > 1 && <Link className="link" href={`/admin/veille/naf${qs(search.page - 1)}`}>← Précédent</Link>}
                <span className="text-muted">Page {search.page} / {pages}</span>
                {search.page < pages && <Link className="link" href={`/admin/veille/naf${qs(search.page + 1)}`}>Suivant →</Link>}
              </nav>
            )}
          </ActionForm>
        )}
      </Card>
    </>
  );
}
