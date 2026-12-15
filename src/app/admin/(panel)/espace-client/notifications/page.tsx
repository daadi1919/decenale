import { desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { clientAccounts, clientNotifications, notificationTemplates } from '@/lib/db/schema';
import { requireEc } from '@/lib/espace-client/server';
import { NOTIFICATION_EVENTS } from '@/lib/espace-client/config';
import { saveAccountEmailTemplate, saveNotificationTemplate } from '@/lib/espace-client/actions/admin-settings';
import { ACCOUNT_EMAILS, ACCOUNT_EMAIL_VARIABLES } from '@/lib/espace-client/activation';
import { ActionForm } from '@/components/admin/ActionForm';
import { Badge, Card, PageHeader, Table, td } from '@/components/admin/ui';
import { dateFr } from '@/components/admin/espace-client/parts';

export const metadata = { title: 'Notifications — Espace client' };

const EMAIL_STATUS: Record<string, string> = { none: '—', sent: 'envoyé', failed: 'échec', not_configured: 'envoi non configuré' };

export default async function NotificationsAdminPage() {
  await requireEc('ec:notifications');
  const [templates, recent] = await Promise.all([
    db.select().from(notificationTemplates),
    db
      .select({ n: clientNotifications, email: clientAccounts.email })
      .from(clientNotifications)
      .innerJoin(clientAccounts, eq(clientAccounts.id, clientNotifications.clientId))
      .orderBy(desc(clientNotifications.createdAt))
      .limit(100),
  ]);
  const emailReady = Boolean(process.env.RESEND_API_KEY && process.env.NOTIFY_FROM_EMAIL);
  return (
    <>
      <PageHeader
        title="Notifications"
        description="Notifications dans l’espace client et, si vous l’activez, par e-mail via l’envoi déjà configuré sur le site. Aucun SMS ni service payant n’est utilisé."
      />
      {!emailReady && <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">L’envoi d’e-mails n’est pas configuré (RESEND_API_KEY, NOTIFY_FROM_EMAIL) : seules les notifications dans l’espace client sont émises.</p>}
      <p className="mb-4 text-sm text-muted">Variable disponible : <code>{'{reference}'}</code>. Les textes ne doivent pas présenter une information comme une décision de l’assureur.</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {NOTIFICATION_EVENTS.map((e) => {
          const t = templates.find((x) => x.event === e.value);
          return (
            <Card key={e.value} title={e.label}>
              <ActionForm action={saveNotificationTemplate} submitLabel="Enregistrer">
                <input type="hidden" name="event" value={e.value} />
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-4 text-sm">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="inApp" defaultChecked={t ? t.inApp : true} /> Dans l’espace client
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="email" defaultChecked={t ? t.email : false} /> Par e-mail
                    </label>
                  </div>
                  <label className="block">
                    <span className="field-label">Titre / objet</span>
                    <input name="subject" defaultValue={t?.subject ?? ''} placeholder={e.title} className="field-input" />
                  </label>
                  <label className="block">
                    <span className="field-label">Texte (facultatif)</span>
                    <textarea name="body" rows={2} defaultValue={t?.body ?? ''} className="field-input" />
                  </label>
                </div>
              </ActionForm>
            </Card>
          );
        })}
      </div>
      <h2 className="mt-8 mb-1 text-lg font-extrabold">E-mails de compte</h2>
      <p className="mb-3 text-sm text-muted">
        Envoyés automatiquement à la finalisation d’un contrat ou par le cabinet, avec le nom commercial, le logo et les coordonnées des paramètres du site, et un bouton « Accéder à mon espace client ». Variables :{' '}
        {ACCOUNT_EMAIL_VARIABLES.map((v) => <code key={v} className="mr-1">{v}</code>)}. Laissez les champs vides pour revenir au texte par défaut.
      </p>
      <div className="grid gap-4 lg:grid-cols-3">
        {ACCOUNT_EMAILS.map((e) => {
          const t = templates.find((x) => x.event === e.event);
          return (
            <Card key={e.event} title={e.label}>
              <ActionForm action={saveAccountEmailTemplate} submitLabel="Enregistrer">
                <input type="hidden" name="event" value={e.event} />
                <label className="block">
                  <span className="field-label">Objet</span>
                  <input name="subject" defaultValue={t?.subject ?? ''} placeholder={e.subject} className="field-input" />
                </label>
                <label className="mt-2 block">
                  <span className="field-label">Texte (obligatoire : {e.required.join(', ')})</span>
                  <textarea name="body" rows={12} defaultValue={t?.body ?? e.body} className="field-input text-sm" />
                </label>
              </ActionForm>
            </Card>
          );
        })}
      </div>
      <h2 className="mt-8 mb-3 text-lg font-extrabold">Dernières notifications émises</h2>
      <Table head={['Date', 'Client', 'Notification', 'E-mail', 'Lue']}>
        {recent.map(({ n, email }) => (
          <tr key={n.id}>
            <td className={td}>{dateFr(n.createdAt)}</td>
            <td className={td}>{email}</td>
            <td className={td}>{n.title}</td>
            <td className={td}>{n.emailStatus === 'failed' ? <Badge tone="bg-red-100 text-red-800">échec</Badge> : (EMAIL_STATUS[n.emailStatus] ?? n.emailStatus)}</td>
            <td className={td}>{n.readAt ? dateFr(n.readAt) : '—'}</td>
          </tr>
        ))}
        {!recent.length && (
          <tr>
            <td className={td} colSpan={5}>Aucune notification.</td>
          </tr>
        )}
      </Table>
    </>
  );
}
