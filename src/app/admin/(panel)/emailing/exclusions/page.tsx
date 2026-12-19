import { requireMail } from '@/lib/emailing/server';
import { listSuppressions, PAGE_SIZE } from '@/lib/emailing/queries';
import { SUPPRESSION_REASONS, suppressionLabel } from '@/lib/emailing/config';
import { addSuppressionAction, removeSuppressionAction } from '@/lib/emailing/actions/suppressions';
import { ActionForm } from '@/components/admin/ActionForm';
import { Card, Empty, PageHeader, Table, td } from '@/components/admin/ui';
import { fmtDate, nf, Pagination } from '@/components/admin/emailing/ui';

export default async function SuppressionsPage(props: PageProps<'/admin/emailing/exclusions'>) {
  await requireMail('mail:suppressions');
  const sp = await props.searchParams;
  const q = typeof sp.q === 'string' ? sp.q.slice(0, 200) : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const { rows, total } = await listSuppressions(q, page);
  return (
    <>
      <PageHeader title="Liste d’exclusion" description={`${nf(total)} adresse(s). Une adresse exclue ne reçoit plus aucun e-mail, quelle que soit la campagne ; aucun import ne la réactive. Désinscriptions, rejets définitifs et plaintes y sont ajoutés automatiquement.`} />
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <Card title="Adresses exclues">
          <form className="mb-3 flex gap-2" role="search">
            <input name="q" defaultValue={q} placeholder="Rechercher une adresse" className="field-input min-h-10 w-72 py-2 text-sm" aria-label="Rechercher une adresse" />
            <button className="btn-secondary btn-sm" type="submit">Rechercher</button>
          </form>
          {rows.length === 0 ? (
            <Empty>Aucune exclusion.</Empty>
          ) : (
            <Table head={['Adresse', 'Motif', 'Source', 'Date', 'Retrait']}>
              {rows.map(({ s, user }) => (
                <tr key={s.id}>
                  <td className={`${td} text-sm`}>{s.emailNormalized}</td>
                  <td className={`${td} text-sm`}>{suppressionLabel(s.reason)}</td>
                  <td className={`${td} text-xs`}>
                    {s.source}
                    {user && <div className="text-muted">{user}</div>}
                    {s.note && <div className="text-muted">{s.note}</div>}
                  </td>
                  <td className={`${td} text-xs text-muted`}>{fmtDate(s.createdAt)}</td>
                  <td className={td}>
                    <details>
                      <summary className="cursor-pointer text-xs text-err underline">Retirer</summary>
                      <ActionForm action={removeSuppressionAction.bind(null, s.id)} inlineSubmit submitLabel="Retirer l’exclusion" submitClassName="mt-2 rounded-full bg-err px-3 py-1 text-xs font-bold text-white" className="mt-2 grid w-64 gap-2 text-xs">
                        <textarea name="justification" required minLength={10} placeholder="Justification (tracée dans le journal)" className="field-input min-h-16 text-xs" />
                        {s.reason === 'complained' && (
                          <label className="flex items-start gap-1">
                            <input type="checkbox" name="confirmComplaint" /> Cette personne a signalé un e-mail comme indésirable ; je dispose d’un nouveau consentement écrit.
                          </label>
                        )}
                      </ActionForm>
                    </details>
                  </td>
                </tr>
              ))}
            </Table>
          )}
          <Pagination page={page} total={total} pageSize={PAGE_SIZE} href={(n) => `/admin/emailing/exclusions?${q ? `q=${encodeURIComponent(q)}&` : ''}page=${n}`} />
        </Card>
        <Card title="Ajouter des adresses">
          <ActionForm action={addSuppressionAction} resetOnSuccess submitLabel="Exclure" className="grid gap-3">
            <label className="field-label">
              Adresses (une par ligne, ou séparées par des virgules)
              <textarea name="emails" required className="field-input min-h-32" />
            </label>
            <label className="field-label">
              Motif
              <select name="reason" defaultValue="opposition" className="field-input">
                {SUPPRESSION_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
            </label>
            <label className="field-label">
              Note
              <input name="note" className="field-input" />
            </label>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
