import { asc } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatEmailTemplates, type chatEmailTemplates as T } from '@/lib/db/schema';
import { getChatSettings, requireChat } from '@/lib/assistance/server';
import { saveSettingsSection, saveTemplateAction } from '@/lib/assistance/actions';
import { Badge, Card, PageHeader } from '@/components/admin/ui';
import { ActionForm } from '@/components/admin/ActionForm';
import { SettingsSectionForm } from '@/components/admin/assistance/parts';

export const metadata = { title: 'Modèles – Assistance' };
const field = 'field-input min-h-0 py-1.5 text-sm';
const VARS = ['client.prenom', 'conversation.reference', 'conseiller.nom', 'cabinet.nom'];

function TemplateFields({ t }: { t?: typeof T.$inferSelect }) {
  return (
    <div className="grid gap-2 md:grid-cols-2">
      <label className="grid gap-1 text-xs font-semibold">
        Clé
        <input name="key" required maxLength={60} defaultValue={t?.key} className={field} />
      </label>
      <label className="grid gap-1 text-xs font-semibold">
        Libellé
        <input name="label" required maxLength={120} defaultValue={t?.label} className={field} />
      </label>
      <label className="grid gap-1 text-xs font-semibold md:col-span-2">
        Objet
        <input name="subject" required maxLength={200} defaultValue={t?.subject} className={field} />
      </label>
      <label className="grid gap-1 text-xs font-semibold md:col-span-2">
        Corps
        <textarea name="body" required rows={6} maxLength={8000} defaultValue={t?.body} className="field-input text-sm" />
      </label>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" name="active" defaultChecked={t?.active ?? true} />
        Actif
      </label>
    </div>
  );
}

export default async function TemplatesPage() {
  await requireChat('chat:settings');
  const [settings, templates] = await Promise.all([getChatSettings(), db.select().from(chatEmailTemplates).orderBy(asc(chatEmailTemplates.label))]);
  return (
    <>
      <PageHeader title="Modèles et réponses rapides" description={`Variables utilisables dans les modèles d’e-mail : ${VARS.map((v) => `{{${v}}}`).join(', ')}. N’y mettez jamais de lien donnant accès à des données sans connexion.`} />
      <Card className="mb-6" title="Nouveau modèle d’e-mail">
        <ActionForm action={saveTemplateAction.bind(null, null)} submitLabel="Créer" resetOnSuccess>
          <TemplateFields />
        </ActionForm>
      </Card>
      {templates.length > 0 && (
        <ul className="mb-8 grid gap-2">
          {templates.map((t) => (
            <li key={t.id}>
              <details className="rounded-2xl border border-line bg-white p-4">
                <summary className="flex cursor-pointer items-center gap-2">
                  <span className="font-semibold text-navy">{t.label}</span>
                  <code className="text-xs text-muted">{t.key}</code>
                  {!t.active && <Badge>Inactif</Badge>}
                </summary>
                <div className="mt-3">
                  <ActionForm action={saveTemplateAction.bind(null, t.id)} submitLabel="Enregistrer">
                    <TemplateFields t={t} />
                  </ActionForm>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
      <Card className="mb-6" title="Réponses rapides (conversation)">
        <SettingsSectionForm action={saveSettingsSection.bind(null, 'cannedReplies')} initial={{ cannedReplies: settings.cannedReplies }} unwrap="cannedReplies" fields={[{ key: 'cannedReplies', label: 'Réponses', type: 'canned' }]} />
      </Card>
      <Card title="Signature des e-mails envoyés au client">
        <SettingsSectionForm action={saveSettingsSection.bind(null, 'signature')} initial={{ signature: settings.signature }} unwrap="signature" fields={[{ key: 'signature', label: 'Signature', type: 'textarea' }]} />
      </Card>
    </>
  );
}
