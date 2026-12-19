import { getMailSettings, getProviderRow, requireMail } from '@/lib/emailing/server';
import { listListsLite, listTemplatesLite } from '@/lib/emailing/queries';
import { saveCampaignAction } from '@/lib/emailing/actions/campaigns';
import { ActionForm } from '@/components/admin/ActionForm';
import { Card, PageHeader } from '@/components/admin/ui';
import { CampaignFields } from '@/components/admin/emailing/CampaignFields';

export default async function NewCampaignPage() {
  await requireMail('mail:campaigns');
  const s = await getMailSettings();
  const [templates, lists, prov] = await Promise.all([listTemplatesLite(), listListsLite(), getProviderRow(s.activeProvider)]);
  return (
    <>
      <PageHeader title="Nouvelle campagne" description="La campagne est créée en brouillon : rien n’est envoyé avant l’activation." back={{ href: '/admin/emailing/campagnes', label: 'Campagnes' }} />
      <Card>
        <ActionForm action={saveCampaignAction.bind(null, null)} redirectTo="/admin/emailing/campagnes" submitLabel="Créer le brouillon">
          <CampaignFields templates={templates} lists={lists} selectedLists={[]} defaults={{ providerKey: s.activeProvider, fromName: prov?.fromName ?? '', fromEmail: prov?.fromEmail ?? '', replyTo: prov?.replyTo ?? '', dailyLimit: s.sending.dailyLimit }} />
        </ActionForm>
      </Card>
    </>
  );
}
