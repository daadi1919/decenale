import Link from 'next/link';
import { requireMail } from '@/lib/emailing/server';
import { duplicateGroups } from '@/lib/emailing/queries';
import { mergeContactsAction } from '@/lib/emailing/actions/contacts';
import { RunButton } from '@/components/admin/veille/parts';
import { Card, Empty, PageHeader } from '@/components/admin/ui';
import { ContactStatus } from '@/components/admin/emailing/ui';

export default async function DuplicatesPage() {
  await requireMail('mail:contacts');
  const groups = await duplicateGroups();
  return (
    <>
      <PageHeader
        title="Doublons probables"
        description="L’adresse e-mail étant unique, les doublons restants partagent un SIRET, ou une raison sociale et un code postal. La fusion complète la première fiche, regroupe listes et historique et conserve toujours l’opposition la plus restrictive."
        back={{ href: '/admin/emailing/contacts', label: 'Contacts' }}
      />
      {groups.length === 0 ? (
        <Empty>Aucun doublon détecté.</Empty>
      ) : (
        <div className="grid gap-4">
          {groups.map((g) => (
            <Card key={g.key} title={g.key}>
              <ul className="grid gap-2 text-sm">
                {g.contacts.map((c, i) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-2">
                    {i === 0 && <span className="rounded-full bg-navy px-2 py-0.5 text-xs font-bold text-white">Fiche conservée</span>}
                    <Link className="link" href={`/admin/emailing/contacts/${c.id}`}>{c.companyName ?? c.email ?? c.id}</Link>
                    <span className="text-muted">{c.email ?? 'sans e-mail'}</span>
                    <ContactStatus status={c.status} />
                  </li>
                ))}
              </ul>
              <div className="mt-3">
                <RunButton action={mergeContactsAction.bind(null, g.contacts[0]!.id, g.contacts.slice(1).map((c) => c.id))}>Fusionner dans la première fiche</RunButton>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
