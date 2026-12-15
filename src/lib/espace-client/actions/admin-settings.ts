'use server';
/** Back-office : paramètres de l'espace client, modèles de notification et file de traitement. */
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { ecJobs, notificationTemplates } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { AuthError, getCurrentUser } from '@/lib/auth/session';
import { EC_PERMISSION_VALUES, ecSettingsSchema, FILE_MIMES, NOTIFICATION_EVENTS, type EcPermission } from '../config';
import { ACCOUNT_EMAILS, missingRequiredVariables, type AccountEmailEvent } from '../activation';
import { retryJob } from '../processing';
import { ecLog, getEcSettings, saveEcSettings } from '../server';
import { all, bool, done, fail, guard, isUuid, processAfterResponse, refresh, str } from './admin-common';

/** Réglages : réservés aux administrateurs (ils attribuent les droits des autres rôles). */
export async function saveEcSettingsAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return fail('Session expirée : reconnectez-vous.');
  if (user.role !== 'admin') return fail(new AuthError('Réservé aux administrateurs.').message);
  const perms = (role: string) => all(fd, `perm_${role}`).filter((p): p is EcPermission => (EC_PERMISSION_VALUES as readonly string[]).includes(p));
  const next = ecSettingsSchema.parse({
    rolePermissions: { editor: perms('editor'), sales: perms('sales') },
    selfSignup: bool(fd, 'selfSignup'),
    uploads: {
      allowedTypes: all(fd, 'allowedTypes').filter((m) => (FILE_MIMES as readonly string[]).includes(m)),
      maxSizeMb: str(fd, 'maxSizeMb').replace(',', '.'),
      maxFilesPerQuestion: str(fd, 'maxFilesPerQuestion'),
    },
    validationText: str(fd, 'validationText'),
    technical: { sliceSeconds: str(fd, 'sliceSeconds'), jobMaxAttempts: str(fd, 'jobMaxAttempts'), httpTimeoutSeconds: str(fd, 'httpTimeoutSeconds') },
    account: { tempPasswordHours: str(fd, 'tempPasswordHours') },
  });
  const before = await getEcSettings();
  await saveEcSettings(next);
  if (before.selfSignup !== next.selfSignup) await ecLog('info', 'parametres', `Inscription libre ${next.selfSignup ? 'activée' : 'désactivée'} par ${user.email}`);
  refresh('/admin/espace-client/parametres', '/espace-client/inscription');
  return done('Paramètres enregistrés.');
}

export async function saveNotificationTemplate(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:notifications');
  if ('error' in g) return g.error;
  const event = str(fd, 'event');
  if (!NOTIFICATION_EVENTS.some((e) => e.value === event)) return fail('Événement inconnu.');
  const values = { inApp: bool(fd, 'inApp'), email: bool(fd, 'email'), subject: str(fd, 'subject').slice(0, 300) || null, body: str(fd, 'body').slice(0, 5000) || null, updatedAt: new Date() };
  await db.insert(notificationTemplates).values({ event, ...values }).onConflictDoUpdate({ target: notificationTemplates.event, set: values });
  refresh('/admin/espace-client/notifications');
  const warn = values.email && (!process.env.RESEND_API_KEY || !process.env.NOTIFY_FROM_EMAIL) ? ' L’envoi d’e-mails n’est pas configuré : aucun e-mail ne partira tant qu’il ne l’est pas.' : '';
  return done(`Modèle enregistré.${warn}`);
}

/** Modèles des e-mails de compte (bienvenue, réinitialisation, nouveau contrat). */
export async function saveAccountEmailTemplate(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:notifications');
  if ('error' in g) return g.error;
  const event = str(fd, 'event') as AccountEmailEvent;
  if (!ACCOUNT_EMAILS.some((e) => e.event === event)) return fail('Modèle inconnu.');
  const subject = str(fd, 'subject').slice(0, 300) || null;
  const body = String(fd.get('body') ?? '').replace(/\r\n/g, '\n').trim().slice(0, 8000) || null;
  if (body) {
    const missing = missingRequiredVariables(event, body);
    if (missing.length) return fail(`Le texte doit contenir : ${missing.join(', ')}.`);
  }
  const values = { inApp: false, email: true, subject, body, updatedAt: new Date() };
  await db.insert(notificationTemplates).values({ event, ...values }).onConflictDoUpdate({ target: notificationTemplates.event, set: values });
  await ecLog('info', 'parametres', `Modèle d’e-mail « ${event} » modifié par ${g.user.email}`);
  refresh('/admin/espace-client/notifications');
  return done(body || subject ? 'Modèle enregistré.' : 'Modèle par défaut rétabli.');
}

export async function retryJobAction(id: string): Promise<ActionResult> {
  const g = await guard('ec:transmit');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Tâche inconnue.');
  await retryJob(id);
  await ecLog('info', 'file', `Tâche relancée par ${g.user.email}`, { jobId: id });
  processAfterResponse(id);
  refresh('/admin/espace-client/journaux');
  return done('Tâche remise en file.');
}

export async function cancelJob(id: string): Promise<ActionResult> {
  const g = await guard('ec:transmit');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Tâche inconnue.');
  const [j] = await db
    .update(ecJobs)
    .set({ status: 'cancelled', finishedAt: new Date() })
    .where(and(eq(ecJobs.id, id), inArray(ecJobs.status, ['queued', 'paused', 'failed'])))
    .returning();
  if (!j) return fail('Cette tâche ne peut pas être annulée (en cours ou terminée).');
  await ecLog('info', 'file', `Tâche annulée par ${g.user.email}`, { jobId: id });
  refresh('/admin/espace-client/journaux');
  return done('Tâche annulée.');
}

export async function runQueueNow(): Promise<ActionResult> {
  const g = await guard('ec:transmit');
  if ('error' in g) return g.error;
  processAfterResponse();
  return done('Traitement de la file lancé.');
}
