import Link from 'next/link';
import { hasMail, requireMail } from '@/lib/emailing/server';
import { listCampaignsLite, listMessages, messageFiltersFrom, PAGE_SIZE } from '@/lib/emailing/queries';
import { MESSAGE_STATUSES } from '@/lib/emailing/config';
import { resolveUncertainAction } from '@/lib/emailing/actions/messages';
import { ActionForm } from '@/components/admin/ActionForm';
import { CheckAll } from '@/components/admin/veille/parts';
import { Empty, PageHeader, Table, td } from '@/components/admin/ui';
import { fmtDate, MessageStatus, nf, Pagination } from '@/components/admin/emailing/ui';

export default async function HistoryPage(props: PageProps<'/admin/emailing/historique'>) {
  const user = await requireMail('mail:read');
  const f = messageFiltersFrom(await props.searchParams);
  const [{ rows, total }, campaigns, canSend] = await Promise.all([listMessages(f), listCampaignsLite(), hasMail(user, 'mail:send')]);
  const p = new URLSearchParams();
  if (f.q) p.set('q', f.q);
  if (f.status) p.set('status', f.status);
  if (f.campaign) p.set('campagne', f.campaign);
  if (f.kind) p.set('type', f.kind);
  const qs = p.toString();
  const sel = 'field-input mt-1 min-h-10 py-2 text-sm';
  const uncertainMode = f.status === 'uncertain' && canSend;

  const table = (
    <Table head={[...(uncertainMode ? [''] : []), 'Destinataire', 'Campagne', 'Objet', 'Statut', 'Tentatives', 'Programmé', 'Envoyé', 'Distribué', 'Fournisseur', 'Dernière erreur']}>
      {uncertainMode && (
        <tr className="bg-mist/40">
          <td className={td}><CheckAll name="ids" formId="history-table" /></td>
          <td className={`${td} text-xs text-muted`} colSpan={10}>Tout sélectionner</td>
        </tr>
      )}
      {rows.map(({ m, campaign, campaignId }) => (
        <tr key={m.id} className="hover:bg-mist/60">
          {uncertainMode && <td className={td}><input type="checkbox" name="ids" value={m.id} aria-label={`Sélectionner ${m.toEmail}`} /></td>}
          <td className={`${td} text-sm`}>{m.contactId ? <Link className="link" href={`/admin/emailing/contacts/${m.contactId}`}>{m.toEmail}</Link> : m.toEmail}</td>
          <td className={`${td} text-sm`}>{campaignId ? <Link className="link" href={`/admin/emailing/campagnes/${campaignId}`}>{campaign}</Link> : m.kind === 'test' ? 'Test' : '—'}</td>
          <td className={`${td} max-w-64 truncate text-xs`}>{m.subject ?? '—'}</td>
          <td className={td}><MessageStatus status={m.status} /></td>
          <td className={td}>{m.attempts}</td>
          <td className={`${td} text-xs`}>{fmtDate(m.scheduledFor)}</td>
          <td className={`${td} text-xs`}>{fmtDate(m.sentAt)}</td>
          <td className={`${td} text-xs`}>{fmtDate(m.deliveredAt)}</td>
          <td className={`${td} text-xs`}>
            {m.providerKey}
            {m.providerMessageId && <div className="font-mono text-[10px] text-muted">{m.providerMessageId}</div>}
          </td>
          <td className={`${td} max-w-64 text-xs text-err`}>{m.lastError ?? ''}</td>
        </tr>
      ))}
    </Table>
  );

  return (
    <>
      <PageHeader title="Historique des envois" description={`${nf(total)} message(s). « Accepté » signifie pris en charge par le fournisseur, pas encore distribué : la distribution est confirmée par les webhooks.`} />
      <form className="mb-4 flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-white p-3" role="search">
        <label className="grid text-xs font-semibold text-muted">
          Destinataire
          <input name="q" defaultValue={f.q} className={`${sel} w-56`} />
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Statut
          <select name="status" defaultValue={f.status ?? ''} className={sel}>
            <option value="">Tous</option>
            {MESSAGE_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Campagne
          <select name="campagne" defaultValue={f.campaign ?? ''} className={sel}>
            <option value="">Toutes</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Type
          <select name="type" defaultValue={f.kind ?? ''} className={sel}>
            <option value="">Tous</option>
            <option value="campaign">Campagne</option>
            <option value="test">Test</option>
          </select>
        </label>
        <button className="btn btn-sm" type="submit">Filtrer</button>
        {qs && <Link href="/admin/emailing/historique" className="link text-sm">Réinitialiser</Link>}
      </form>
      {rows.length === 0 ? (
        <Empty>Aucun message.</Empty>
      ) : uncertainMode ? (
        <ActionForm action={resolveUncertainAction} inlineSubmit submitLabel="Appliquer à la sélection" className="grid gap-3">
          <div className="rounded-2xl border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900">
            Ces messages ont reçu une réponse incertaine du fournisseur. Vérifiez dans son tableau de bord s’ils sont partis avant de choisir :
            <select name="op" className="field-input ml-2 inline-block min-h-9 w-auto py-1 text-sm" defaultValue="accepted">
              <option value="accepted">Ils ont bien été envoyés</option>
              <option value="failed">Ils ne sont pas partis : marquer en échec</option>
              <option value="requeue">Ils ne sont pas partis : remettre en file</option>
            </select>
          </div>
          <div id="history-table">{table}</div>
        </ActionForm>
      ) : (
        table
      )}
      <Pagination page={f.page} total={total} pageSize={PAGE_SIZE} href={(n) => `/admin/emailing/historique?${qs}${qs ? '&' : ''}page=${n}`} />
    </>
  );
}
