import 'server-only';
/**
 * Notifications des clients : toujours visibles dans l'espace client (sauf désactivation du
 * modèle), et par e-mail uniquement si l'administrateur l'active pour l'événement et si l'envoi
 * existant (Resend) est déjà configuré. Les textes par défaut sont neutres.
 */
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { clientAccounts, clientNotifications, notificationTemplates } from '@/lib/db/schema';
import { sendEmail } from '@/lib/notifications';
import { getSettings } from '@/lib/content/queries';
import { NOTIFICATION_EVENTS, renderTemplate, type NotificationEvent } from './config';
import { ecLog, siteBaseUrl } from './server';

export async function notifyClient(clientId: string, event: NotificationEvent, vars: { reference?: string | null }, opts: { claimId?: string | null; link?: string | null } = {}) {
  try {
    const def = NOTIFICATION_EVENTS.find((e) => e.value === event)!;
    const [tpl] = await db.select().from(notificationTemplates).where(eq(notificationTemplates.event, event));
    const inApp = tpl ? tpl.inApp : true;
    const wantsEmail = tpl ? tpl.email : false;
    const v = { reference: vars.reference ?? '' };
    const title = renderTemplate(tpl?.subject?.trim() || def.title, v).trim();
    const body = tpl?.body?.trim() ? renderTemplate(tpl.body, v) : null;
    let emailStatus = 'none';
    if (wantsEmail) {
      const [client] = await db.select({ email: clientAccounts.email, status: clientAccounts.status }).from(clientAccounts).where(eq(clientAccounts.id, clientId));
      if (!process.env.RESEND_API_KEY || !process.env.NOTIFY_FROM_EMAIL) emailStatus = 'not_configured';
      else if (client && client.status === 'active') {
        const { site } = await getSettings();
        const link = opts.link ? `${siteBaseUrl()}${opts.link}` : `${siteBaseUrl()}/espace-client`;
        const ok = await sendEmail([client.email], `[${site.name || 'Espace client'}] ${title}`, [body ?? title, '', `Consulter votre espace client : ${link}`].join('\n'));
        emailStatus = ok ? 'sent' : 'failed';
      }
    }
    if (inApp || emailStatus !== 'none') {
      await db.insert(clientNotifications).values({ clientId, event, title, body, link: opts.link ?? null, claimId: opts.claimId ?? null, emailStatus, readAt: inApp ? null : new Date() });
    }
  } catch (err) {
    await ecLog('error', 'notification', `Notification « ${event} » non créée`, { data: { error: String(err) }, claimId: opts.claimId ?? null });
  }
}

/** E-mails de compte (activation, vérification, réinitialisation) : envoi existant uniquement. */
export async function sendAccountEmail(to: string, subject: string, lines: string[]): Promise<boolean> {
  if (!process.env.RESEND_API_KEY || !process.env.NOTIFY_FROM_EMAIL) return false;
  const { site } = await getSettings();
  try {
    return await sendEmail([to], `[${site.name || 'Espace client'}] ${subject}`, lines.join('\n'));
  } catch {
    return false;
  }
}
