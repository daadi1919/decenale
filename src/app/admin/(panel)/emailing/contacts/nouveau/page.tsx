import { requireMail } from '@/lib/emailing/server';
import { listCustomFields, listListsLite } from '@/lib/emailing/queries';
import { saveContactAction } from '@/lib/emailing/actions/contacts';
import { ActionForm } from '@/components/admin/ActionForm';
import { Card, PageHeader } from '@/components/admin/ui';
import { ContactFields } from '@/components/admin/emailing/ContactFields';

export default async function NewContactPage() {
  await requireMail('mail:contacts');
  const [custom, lists] = await Promise.all([listCustomFields(), listListsLite()]);
  return (
    <>
      <PageHeader title="Nouveau contact" back={{ href: '/admin/emailing/contacts', label: 'Contacts' }} />
      <Card>
        <ActionForm action={saveContactAction.bind(null, null)} redirectTo="/admin/emailing/contacts" submitLabel="Créer le contact">
          <ContactFields custom={custom} lists={lists} memberOf={[]} />
        </ActionForm>
      </Card>
    </>
  );
}
