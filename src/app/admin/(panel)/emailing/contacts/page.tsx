import Link from 'next/link';
import { hasMail, requireMail } from '@/lib/emailing/server';
import { contactFiltersFrom, listContacts, listListsLite, PAGE_SIZE } from '@/lib/emailing/queries';
import { filtersToQuery } from '@/lib/emailing/engine/filters';
import { CONSENT_STATUSES, CONTACT_STATUSES } from '@/lib/emailing/config';
import { bulkContactsAction } from '@/lib/emailing/actions/contacts';
import { ActionForm } from '@/components/admin/ActionForm';
import { CheckAll } from '@/components/admin/veille/parts';
import { Badge, Empty, PageHeader, Table, td } from '@/components/admin/ui';
import { Consent, ContactStatus, nf, Pagination } from '@/components/admin/emailing/ui';

export default async function ContactsPage(props: PageProps<'/admin/emailing/contacts'>) {
  const user = await requireMail('mail:contacts');
  const { filters: f, page } = contactFiltersFrom(await props.searchParams);
  const [{ rows, total }, lists, canExport] = await Promise.all([listContacts(f, page), listListsLite(), hasMail(user, 'mail:export')]);
  const qs = filtersToQuery(f);
  const sel = 'field-input mt-1 min-h-10 py-2 text-sm';

  return (
    <>
      <PageHeader
        title="Contacts"
        description={`${nf(total)} contact${total > 1 ? 's' : ''}. Un contact peut appartenir à plusieurs listes sans être dupliqué ; l’adresse e-mail est unique.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/emailing/contacts/nouveau" className="btn btn-sm">Nouveau contact</Link>
            <Link href="/admin/emailing/importations/nouvelle" className="btn-secondary btn-sm">Importer</Link>
            <Link href="/admin/emailing/contacts/doublons" className="btn-secondary btn-sm">Doublons</Link>
            {canExport && (
              <>
                <a href={`/admin/export-emailing?format=csv&${qs}`} className="btn-secondary btn-sm">Export CSV</a>
                <a href={`/admin/export-emailing?format=xlsx&${qs}`} className="btn-secondary btn-sm">Export Excel</a>
              </>
            )}
          </div>
        }
      />
      <form className="mb-4 flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-white p-3" role="search">
        <label className="grid text-xs font-semibold text-muted">
          Recherche
          <input name="q" defaultValue={f.q} placeholder="Nom, e-mail, entreprise, SIRET…" className={`${sel} w-64`} />
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Liste
          <select name="listId" defaultValue={f.listId ?? ''} className={sel}>
            <option value="">Toutes</option>
            {lists.map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Statut
          <select name="status" defaultValue={f.status ?? ''} className={sel}>
            <option value="">Tous</option>
            {CONTACT_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Consentement
          <select name="consent" defaultValue={f.consent ?? ''} className={sel}>
            <option value="">Tous</option>
            {CONSENT_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Départements
          <input name="department" defaultValue={f.department} placeholder="95, 78" className={`${sel} w-24`} />
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Codes postaux
          <input name="postalCode" defaultValue={f.postalCode} placeholder="95000, 950" className={`${sel} w-28`} />
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Code NAF
          <input name="naf" defaultValue={f.naf} placeholder="43.2" className={`${sel} w-24`} />
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Ville
          <input name="city" defaultValue={f.city} className={`${sel} w-32`} />
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Tag
          <input name="tag" defaultValue={f.tag} className={`${sel} w-28`} />
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Source
          <input name="source" defaultValue={f.source} className={`${sel} w-28`} />
        </label>
        <label className="grid text-xs font-semibold text-muted">
          E-mail
          <select name="hasEmail" defaultValue={f.hasEmail ?? ''} className={sel}>
            <option value="">Indifférent</option>
            <option value="yes">Avec e-mail</option>
            <option value="no">Sans e-mail</option>
          </select>
        </label>
        <label className="grid text-xs font-semibold text-muted">
          Rattachement
          <select name="linked" defaultValue={f.linked ?? ''} className={sel}>
            <option value="">Indifférent</option>
            <option value="veille">Fiche de veille</option>
            <option value="lead">Demande / client</option>
            <option value="any">L’un ou l’autre</option>
          </select>
        </label>
        <button className="btn btn-sm" type="submit">Filtrer</button>
        {qs && <Link href="/admin/emailing/contacts" className="link text-sm">Réinitialiser</Link>}
      </form>

      {rows.length === 0 ? (
        <Empty>Aucun contact ne correspond.</Empty>
      ) : (
        <ActionForm action={bulkContactsAction} inlineSubmit submitLabel="Appliquer à la sélection" className="grid gap-3">
          <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-white p-3 text-sm">
            <label className="grid text-xs font-semibold text-muted">
              Action groupée
              <select name="op" className="field-input mt-1 min-h-10 py-2 text-sm" defaultValue="addToLists">
                <option value="addToLists">Ajouter aux listes</option>
                <option value="removeFromList">Retirer des listes</option>
                <option value="exclude">Ajouter à la liste d’exclusion</option>
                <option value="delete">Supprimer</option>
              </select>
            </label>
            <label className="grid text-xs font-semibold text-muted">
              Listes (manuelles)
              <select name="listIds" multiple className="field-input mt-1 min-h-10 py-1 text-sm" size={Math.min(4, Math.max(2, lists.length))}>
                {lists
                  .filter((l) => l.kind === 'manual')
                  .map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 self-center text-xs">
              <input type="checkbox" name="confirmDelete" /> Je confirme la suppression
            </label>
          </div>
          <div id="contacts-table">
            <Table head={['', 'Contact', 'Entreprise', 'Localisation', 'Consentement', 'Statut', 'Listes']}>
              <tr className="bg-mist/40">
                <td className={td}>
                  <CheckAll name="ids" formId="contacts-table" />
                </td>
                <td className={`${td} text-xs text-muted`} colSpan={6}>Tout sélectionner sur cette page</td>
              </tr>
              {rows.map(({ c, lists: ls }) => (
                <tr key={c.id} className="hover:bg-mist/60">
                  <td className={td}>
                    <input type="checkbox" name="ids" value={c.id} aria-label={`Sélectionner ${c.email ?? c.companyName ?? ''}`} />
                  </td>
                  <td className={td}>
                    <Link href={`/admin/emailing/contacts/${c.id}`} className="font-bold text-navy hover:underline">
                      {[c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || 'Sans nom'}
                    </Link>
                    <div className="text-xs text-muted">{c.email ?? <span className="text-err">Sans e-mail</span>}</div>
                  </td>
                  <td className={td}>
                    {c.companyName ?? '—'}
                    {c.siret && <div className="font-mono text-xs text-muted">{c.siret}</div>}
                    {(c.veilleCompanyId || c.leadId) && <Badge tone="bg-sky text-navy">{c.leadId ? 'Demande liée' : 'Veille liée'}</Badge>}
                  </td>
                  <td className={`${td} text-sm`}>
                    {c.city ?? '—'}
                    {c.department && <span className="text-xs text-muted"> ({c.department})</span>}
                  </td>
                  <td className={td}>
                    <Consent status={c.consentStatus} />
                  </td>
                  <td className={td}>
                    <ContactStatus status={c.status} />
                  </td>
                  <td className={`${td} text-xs`}>{ls.join(', ') || '—'}</td>
                </tr>
              ))}
            </Table>
          </div>
        </ActionForm>
      )}
      <Pagination page={page} total={total} pageSize={PAGE_SIZE} href={(p) => `/admin/emailing/contacts?${qs}${qs ? '&' : ''}page=${p}`} />
    </>
  );
}
