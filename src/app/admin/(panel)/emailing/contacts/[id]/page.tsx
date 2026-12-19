import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireMail } from '@/lib/emailing/server';
import { getContact, listCustomFields, listListsLite } from '@/lib/emailing/queries';
import { deleteContactAction, saveContactAction } from '@/lib/emailing/actions/contacts';
import { suppressionLabel } from '@/lib/emailing/config';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { Card, Empty, PageHeader, Table, td } from '@/components/admin/ui';
import { ContactFields } from '@/components/admin/emailing/ContactFields';
import { fmtDate, MessageStatus } from '@/components/admin/emailing/ui';

export default async function ContactPage(props: PageProps<'/admin/emailing/contacts/[id]'>) {
  await requireMail('mail:contacts');
  const { id } = await props.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [data, custom, lists] = await Promise.all([getContact(id), listCustomFields(), listListsLite()]);
  if (!data) notFound();
  const { c, messages, suppression, listIds } = data;
  return (
    <>
      <PageHeader
        title={[c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || c.companyName || 'Contact'}
        description={`Créé le ${fmtDate(c.createdAt)} · ${c.sentCount} e-mail(s) envoyé(s)${c.lastSentAt ? ` · dernier le ${fmtDate(c.lastSentAt)}` : ''}`}
        back={{ href: '/admin/emailing/contacts', label: 'Contacts' }}
        actions={<DangerButton action={deleteContactAction.bind(null, c.id)} label="Supprimer le contact" />}
      />
      {suppression && (
        <div role="alert" className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          Adresse dans la liste d’exclusion ({suppressionLabel(suppression.reason)}, {fmtDate(suppression.createdAt)}) : aucun envoi possible.
        </div>
      )}
      {(c.veilleCompanyId || c.leadId) && (
        <p className="mb-4 text-sm">
          {c.veilleCompanyId && <Link className="link mr-4" href={`/admin/veille/entreprises/${c.veilleCompanyId}`}>Voir la fiche de veille</Link>}
          {c.leadId && <Link className="link" href={`/admin/demandes/${c.leadId}`}>Voir la demande</Link>}
        </p>
      )}
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <Card title="Fiche">
          <ActionForm action={saveContactAction.bind(null, c.id)}>
            <ContactFields c={c} custom={custom} lists={lists} memberOf={listIds} />
          </ActionForm>
        </Card>
        <Card title="Historique des e-mails">
          {messages.length === 0 ? (
            <Empty>Aucun e-mail.</Empty>
          ) : (
            <Table head={['Date', 'Campagne / objet', 'Statut']}>
              {messages.map(({ m, campaign }) => (
                <tr key={m.id}>
                  <td className={`${td} text-xs`}>{fmtDate(m.sentAt ?? m.createdAt)}</td>
                  <td className={`${td} text-sm`}>
                    {campaign ?? (m.kind === 'test' ? 'Envoi de test' : '—')}
                    {m.subject && <div className="text-xs text-muted">{m.subject}</div>}
                  </td>
                  <td className={td}>
                    <MessageStatus status={m.status} />
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
