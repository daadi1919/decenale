import { getMailSettings, requireMail } from '@/lib/emailing/server';
import { listCustomFields } from '@/lib/emailing/queries';
import { editorContext } from '@/lib/emailing/editor-context';
import { saveTemplateAction } from '@/lib/emailing/actions/templates';
import { ActionForm } from '@/components/admin/ActionForm';
import { Card, PageHeader } from '@/components/admin/ui';
import { TemplateEditor } from '@/components/admin/emailing/TemplateEditor';

const STARTER = '<p>Bonjour {{civilite|}} {{nom|Madame, Monsieur}},</p><p>Votre message ici.</p><p>{{signature|}}</p>';

export default async function NewTemplatePage() {
  await requireMail('mail:templates');
  const [s, custom] = await Promise.all([getMailSettings(), listCustomFields()]);
  const ctx = editorContext(s, custom);
  return (
    <>
      <PageHeader title="Nouveau modèle" back={{ href: '/admin/emailing/modeles', label: 'Modèles' }} />
      <Card>
        <ActionForm action={saveTemplateAction.bind(null, null)} redirectTo="/admin/emailing/modeles" submitLabel="Créer le modèle">
          <TemplateEditor defaults={{ name: '', description: '', subject: '', html: STARTER, text: '', status: 'draft' }} {...ctx} />
        </ActionForm>
      </Card>
    </>
  );
}
