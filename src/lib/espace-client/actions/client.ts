'use server';
/**
 * Actions de l'espace client (côté assuré). Chaque action vérifie la session du client et
 * limite l'accès à ses propres données.
 */
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { and, eq, gt, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { claimDocumentRequests, clientAccounts, clientFiles, clientNotifications, clientSessions, claimMessages } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { hashPassword, PASSWORD_MIN_LENGTH, verifyPassword } from '@/lib/auth/password';
import { rateLimit } from '@/lib/security/rate-limit';
import { getClientIp, hashIp } from '@/lib/security/request';
import {
  assertClient,
  ClientAuthError,
  consumeClientToken,
  createClientSession,
  currentSessionId,
  destroyClientSession,
  destroyOtherClientSessions,
  issueClientToken,
} from '../client-auth';
import { abandonDraft, ClaimError, getOwnedClaim, removeDraftFile, saveAnswer, startClaim, validateClaim } from '../claims';
import { addClientReply, enqueueJob, runQueue } from '../processing';
import { notifyClient, sendAccountEmail } from '../notify';
import { ecLog, getEcSettings, siteBaseUrl } from '../server';
import type { EngineState } from '../questionnaire/engine';

const DUMMY_HASH = 'scrypt$32768$8$1$c2FsdHNhbHRzYWx0c2FsdA$' + 'A'.repeat(86);
const emailSchema = z.email().max(254).transform((v) => v.trim().toLowerCase());
const str = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const fail = (message: string, errors?: string[]): ActionResult => ({ ok: false, message, errors });
const isUuid = (v: string) => z.uuid().safeParse(v).success;

function passwordErrors(pw: string, confirm: string): string[] {
  const errors: string[] = [];
  if (pw.length < PASSWORD_MIN_LENGTH) errors.push(`Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`);
  if (pw.length > 200) errors.push('Mot de passe trop long.');
  if (pw !== confirm) errors.push('Les deux mots de passe ne correspondent pas.');
  return errors;
}

const errMessage = (e: unknown) => (e instanceof ClaimError || e instanceof ClientAuthError ? e.message : 'Une erreur est survenue.');

/** Traite la file juste après la réponse (transmission sans attendre la tâche planifiée). */
async function processSoon() {
  after(async () => {
    try {
      const { technical } = await getEcSettings();
      await runQueue(Math.min(technical.sliceSeconds, 240) * 1000, { mode: 'web' });
    } catch (err) {
      console.error('[espace-client] traitement différé', err);
    }
  });
}

/* ───────────── Authentification ───────────── */

export async function clientLogin(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const parsed = emailSchema.safeParse(fd.get('email'));
  const password = String(fd.get('password') ?? '');
  if (!parsed.success || !password || password.length > 200) return fail('Identifiants invalides.');
  const ip = hashIp(await getClientIp());
  const allowed = (await rateLimit(`ec-login:ip:${ip}`, 10, 900)) && (await rateLimit(`ec-login:email:${parsed.data}`, 5, 900));
  if (!allowed) return fail('Trop de tentatives. Réessayez dans 15 minutes.');
  const [acc] = await db.select().from(clientAccounts).where(eq(clientAccounts.email, parsed.data));
  const valid = await verifyPassword(password, acc?.passwordHash ?? DUMMY_HASH);
  if (!acc || !valid) return fail('Identifiants invalides.');
  if (acc.status === 'suspended') return fail('Ce compte est suspendu. Contactez le cabinet.');
  if (acc.status !== 'active') return fail('Ce compte n’est pas encore activé : utilisez le lien d’activation reçu.');
  const now = new Date();
  if (acc.mustChangePassword && acc.tempPasswordExpiresAt && acc.tempPasswordExpiresAt < now) {
    return fail('Votre mot de passe temporaire a expiré. Utilisez « Mot de passe oublié » pour en choisir un nouveau, ou contactez le cabinet.');
  }
  await db.update(clientAccounts).set({ lastLoginAt: now, firstLoginAt: acc.firstLoginAt ?? now }).where(eq(clientAccounts.id, acc.id));
  await createClientSession(acc.id);
  redirect(acc.mustChangePassword ? '/espace-client/premiere-connexion' : '/espace-client');
}

/**
 * Première connexion avec un mot de passe temporaire : choix obligatoire d'un mot de passe
 * personnel. Le mot de passe temporaire devient immédiatement inutilisable.
 */
export async function setInitialPassword(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const id = await currentSessionId();
  if (!id) return fail('Session expirée : reconnectez-vous.');
  const [row] = await db
    .select({ acc: clientAccounts })
    .from(clientSessions)
    .innerJoin(clientAccounts, eq(clientAccounts.id, clientSessions.clientId))
    .where(and(eq(clientSessions.id, id), gt(clientSessions.expiresAt, new Date())));
  const acc = row?.acc;
  if (!acc || acc.status !== 'active') return fail('Session expirée : reconnectez-vous.');
  if (!acc.mustChangePassword) redirect('/espace-client');
  if (!(await rateLimit(`ec-pw:${acc.id}`, 5, 900))) return fail('Trop de tentatives. Réessayez dans 15 minutes.');
  const pw = String(fd.get('password') ?? '');
  const errors = passwordErrors(pw, String(fd.get('confirm') ?? ''));
  if (acc.passwordHash && pw && (await verifyPassword(pw, acc.passwordHash))) errors.push('Choisissez un mot de passe différent du mot de passe temporaire.');
  if (fd.get('consent') !== 'on') errors.push('Veuillez accepter le traitement de vos données pour utiliser votre espace client.');
  if (errors.length) return fail('Formulaire incomplet.', errors);
  const now = new Date();
  const [done] = await db
    .update(clientAccounts)
    .set({ passwordHash: await hashPassword(pw), mustChangePassword: false, tempPasswordExpiresAt: null, passwordChangedAt: now, emailVerifiedAt: acc.emailVerifiedAt ?? now, updatedAt: now })
    .where(and(eq(clientAccounts.id, acc.id), eq(clientAccounts.mustChangePassword, true)))
    .returning({ id: clientAccounts.id });
  if (done) {
    await destroyOtherClientSessions(acc.id, id);
    await notifyClient(acc.id, 'account_activated', {});
    await ecLog('info', 'compte', 'Mot de passe temporaire remplacé à la première connexion', { data: { clientId: acc.id } });
  }
  redirect('/espace-client');
}

export async function clientLogout() {
  await destroyClientSession();
  redirect('/espace-client/connexion');
}

export async function clientSignup(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const settings = await getEcSettings();
  if (!settings.selfSignup) return fail('L’inscription en ligne n’est pas ouverte. Contactez le cabinet.');
  const ip = hashIp(await getClientIp());
  if (!(await rateLimit(`ec-signup:ip:${ip}`, 5, 3600))) return fail('Trop de demandes. Réessayez plus tard.');
  const parsed = emailSchema.safeParse(fd.get('email'));
  if (!parsed.success) return fail('Adresse e-mail invalide.');
  const firstName = str(fd, 'firstName').slice(0, 100);
  const lastName = str(fd, 'lastName').slice(0, 100);
  const pw = String(fd.get('password') ?? '');
  const errors = passwordErrors(pw, String(fd.get('confirm') ?? ''));
  if (!firstName || !lastName) errors.push('Nom et prénom requis.');
  if (fd.get('consent') !== 'on') errors.push('Veuillez accepter le traitement de vos données pour créer votre compte.');
  if (errors.length) return fail('Formulaire incomplet.', errors);
  const neutral: ActionResult = { ok: true, message: 'Si cette adresse peut être utilisée, un e-mail de confirmation vient d’être envoyé.' };
  const [existing] = await db.select({ id: clientAccounts.id }).from(clientAccounts).where(eq(clientAccounts.email, parsed.data));
  if (existing) return neutral; // ne révèle pas l'existence d'un compte
  const [acc] = await db.insert(clientAccounts).values({ email: parsed.data, firstName, lastName, passwordHash: await hashPassword(pw), status: 'pending' }).returning({ id: clientAccounts.id });
  const token = await issueClientToken(acc!.id, 'email_verification', parsed.data);
  const sent = await sendAccountEmail(parsed.data, 'Confirmez votre adresse e-mail', [
    'Bonjour,',
    '',
    'Pour activer votre espace client, confirmez votre adresse e-mail :',
    `${siteBaseUrl()}/espace-client/verification-email/${token}`,
    '',
    'Ce lien est valable 48 heures. Si vous n’êtes pas à l’origine de cette demande, ignorez ce message.',
  ]);
  if (!sent) await ecLog('warning', 'compte', 'Inscription : e-mail de confirmation non envoyé (envoi d’e-mails non configuré)', { data: { clientId: acc!.id } });
  return neutral;
}

/** Activation d'un compte créé par le cabinet : choix du mot de passe. */
export async function activateAccount(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const pw = String(fd.get('password') ?? '');
  const errors = passwordErrors(pw, String(fd.get('confirm') ?? ''));
  if (fd.get('consent') !== 'on') errors.push('Veuillez accepter le traitement de vos données pour activer votre compte.');
  if (errors.length) return fail('Formulaire incomplet.', errors);
  const row = await consumeClientToken(str(fd, 'token'), 'activation');
  if (!row) return fail('Ce lien d’activation n’est plus valable. Demandez-en un nouveau au cabinet.');
  const [acc] = await db.select().from(clientAccounts).where(eq(clientAccounts.id, row.clientId));
  if (!acc || acc.status === 'suspended') return fail('Ce compte ne peut pas être activé. Contactez le cabinet.');
  await db
    .update(clientAccounts)
    .set({ passwordHash: await hashPassword(pw), status: 'active', emailVerifiedAt: acc.emailVerifiedAt ?? new Date(), updatedAt: new Date() })
    .where(eq(clientAccounts.id, acc.id));
  await notifyClient(acc.id, 'account_activated', {});
  await createClientSession(acc.id);
  redirect('/espace-client');
}

/** Confirmation d'adresse : inscription (activation) ou changement d'adresse. */
export async function confirmEmail(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const row = await consumeClientToken(str(fd, 'token'), 'email_verification');
  if (!row) return fail('Ce lien de confirmation n’est plus valable.');
  const [acc] = await db.select().from(clientAccounts).where(eq(clientAccounts.id, row.clientId));
  if (!acc || acc.status === 'suspended') return fail('Ce compte ne peut pas être confirmé. Contactez le cabinet.');
  if (acc.status === 'pending' && row.email === acc.email) {
    await db.update(clientAccounts).set({ status: 'active', emailVerifiedAt: new Date(), updatedAt: new Date() }).where(eq(clientAccounts.id, acc.id));
    await notifyClient(acc.id, 'account_activated', {});
    return { ok: true, message: 'Adresse confirmée : votre compte est activé. Vous pouvez vous connecter.' };
  }
  if (row.email && acc.pendingEmail === row.email) {
    const [taken] = await db.select({ id: clientAccounts.id }).from(clientAccounts).where(eq(clientAccounts.email, row.email));
    if (taken) return fail('Cette adresse est déjà utilisée par un autre compte.');
    await db.update(clientAccounts).set({ email: row.email, pendingEmail: null, emailVerifiedAt: new Date(), updatedAt: new Date() }).where(eq(clientAccounts.id, acc.id));
    return { ok: true, message: 'Votre nouvelle adresse e-mail est confirmée.' };
  }
  return fail('Ce lien ne correspond à aucune demande en cours.');
}

export async function requestPasswordReset(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const neutral: ActionResult = { ok: true, message: 'Si un compte actif correspond à cette adresse, un lien de réinitialisation vient d’être envoyé.' };
  const parsed = emailSchema.safeParse(fd.get('email'));
  if (!parsed.success) return fail('Adresse e-mail invalide.');
  const ip = hashIp(await getClientIp());
  if (!(await rateLimit(`ec-reset:ip:${ip}`, 5, 3600)) || !(await rateLimit(`ec-reset:email:${parsed.data}`, 3, 3600))) return neutral;
  const [acc] = await db.select().from(clientAccounts).where(eq(clientAccounts.email, parsed.data));
  if (!acc || acc.status !== 'active') return neutral;
  const token = await issueClientToken(acc.id, 'password_reset');
  const sent = await sendAccountEmail(acc.email, 'Réinitialisation de votre mot de passe', [
    'Bonjour,',
    '',
    'Pour choisir un nouveau mot de passe pour votre espace client :',
    `${siteBaseUrl()}/espace-client/reinitialisation/${token}`,
    '',
    'Ce lien est valable une heure. Si vous n’êtes pas à l’origine de cette demande, ignorez ce message.',
  ]);
  if (!sent) await ecLog('warning', 'compte', 'Réinitialisation : e-mail non envoyé (envoi d’e-mails non configuré)', { data: { clientId: acc.id } });
  return neutral;
}

export async function resetPassword(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const pw = String(fd.get('password') ?? '');
  const errors = passwordErrors(pw, String(fd.get('confirm') ?? ''));
  if (errors.length) return fail('Formulaire incomplet.', errors);
  const row = await consumeClientToken(str(fd, 'token'), 'password_reset');
  if (!row) return fail('Ce lien de réinitialisation n’est plus valable.');
  await db
    .update(clientAccounts)
    .set({ passwordHash: await hashPassword(pw), mustChangePassword: false, tempPasswordExpiresAt: null, passwordChangedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(clientAccounts.id, row.clientId), eq(clientAccounts.status, 'active')));
  await destroyOtherClientSessions(row.clientId);
  return { ok: true, message: 'Mot de passe modifié. Vous pouvez vous connecter.' };
}

/* ───────────── Mon compte ───────────── */

export async function updateProfile(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const me = await assertClient();
    const firstName = str(fd, 'firstName').slice(0, 100);
    const lastName = str(fd, 'lastName').slice(0, 100);
    const phone = str(fd, 'phone').replace(/[^\d+ .()-]/g, '').slice(0, 30);
    if (!firstName || !lastName) return fail('Nom et prénom requis.');
    await db.update(clientAccounts).set({ firstName, lastName, phone: phone || null, updatedAt: new Date() }).where(eq(clientAccounts.id, me.id));
    revalidatePath('/espace-client/compte');
    return { ok: true, message: 'Informations enregistrées.' };
  } catch (e) {
    return fail(errMessage(e));
  }
}

export async function changePassword(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const me = await assertClient();
    if (!(await rateLimit(`ec-pw:${me.id}`, 5, 900))) return fail('Trop de tentatives. Réessayez dans 15 minutes.');
    const [acc] = await db.select().from(clientAccounts).where(eq(clientAccounts.id, me.id));
    if (!acc?.passwordHash || !(await verifyPassword(String(fd.get('current') ?? ''), acc.passwordHash))) return fail('Mot de passe actuel incorrect.');
    const pw = String(fd.get('password') ?? '');
    const errors = passwordErrors(pw, String(fd.get('confirm') ?? ''));
    if (errors.length) return fail('Formulaire incomplet.', errors);
    await db.update(clientAccounts).set({ passwordHash: await hashPassword(pw), passwordChangedAt: new Date(), updatedAt: new Date() }).where(eq(clientAccounts.id, me.id));
    await destroyOtherClientSessions(me.id, await currentSessionId());
    return { ok: true, message: 'Mot de passe modifié. Vos autres sessions ont été fermées.' };
  } catch (e) {
    return fail(errMessage(e));
  }
}

export async function requestEmailChange(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const me = await assertClient();
    const parsed = emailSchema.safeParse(fd.get('email'));
    if (!parsed.success) return fail('Adresse e-mail invalide.');
    if (!(await rateLimit(`ec-email:${me.id}`, 3, 3600))) return fail('Trop de demandes. Réessayez plus tard.');
    const [acc] = await db.select().from(clientAccounts).where(eq(clientAccounts.id, me.id));
    if (!acc?.passwordHash || !(await verifyPassword(String(fd.get('current') ?? ''), acc.passwordHash))) return fail('Mot de passe incorrect.');
    if (parsed.data === acc.email) return fail('C’est déjà votre adresse actuelle.');
    if (!process.env.RESEND_API_KEY || !process.env.NOTIFY_FROM_EMAIL) return fail('La confirmation par e-mail n’est pas disponible pour le moment : contactez le cabinet pour modifier votre adresse.');
    await db.update(clientAccounts).set({ pendingEmail: parsed.data, updatedAt: new Date() }).where(eq(clientAccounts.id, me.id));
    const token = await issueClientToken(me.id, 'email_verification', parsed.data);
    const sent = await sendAccountEmail(parsed.data, 'Confirmez votre nouvelle adresse e-mail', [
      'Bonjour,',
      '',
      'Pour confirmer cette adresse pour votre espace client :',
      `${siteBaseUrl()}/espace-client/verification-email/${token}`,
      '',
      'Ce lien est valable 48 heures.',
    ]);
    if (!sent) return fail('L’e-mail de confirmation n’a pas pu être envoyé. Réessayez plus tard.');
    return { ok: true, message: 'Un lien de confirmation a été envoyé à la nouvelle adresse. Votre adresse actuelle reste active d’ici là.' };
  } catch (e) {
    return fail(errMessage(e));
  }
}

export async function closeOtherSessions(): Promise<ActionResult> {
  try {
    const me = await assertClient();
    await destroyOtherClientSessions(me.id, await currentSessionId());
    revalidatePath('/espace-client/compte');
    return { ok: true, message: 'Les autres sessions ont été fermées.' };
  } catch (e) {
    return fail(errMessage(e));
  }
}

export async function markNotificationsRead(): Promise<ActionResult> {
  try {
    const me = await assertClient();
    await db.update(clientNotifications).set({ readAt: new Date() }).where(and(eq(clientNotifications.clientId, me.id), isNull(clientNotifications.readAt)));
    revalidatePath('/espace-client', 'layout');
    return { ok: true, message: 'Notifications marquées comme lues.' };
  } catch (e) {
    return fail(errMessage(e));
  }
}

/* ───────────── Déclaration de sinistre ───────────── */

export async function startClaimAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let id: string;
  try {
    const me = await assertClient();
    if (!(await rateLimit(`ec-claim-start:${me.id}`, 20, 3600))) return fail('Trop de déclarations commencées. Réessayez plus tard.');
    const contractId = str(fd, 'contractId') || null;
    const questionnaireId = str(fd, 'questionnaireId');
    if (!isUuid(questionnaireId) || (contractId && !isUuid(contractId))) return fail('Veuillez choisir le type de déclaration.');
    id = await startClaim(me.id, contractId, questionnaireId);
  } catch (e) {
    return fail(errMessage(e));
  }
  redirect(`/espace-client/sinistres/${id}`);
}

export type AnswerResult = { ok: true; state: EngineState } | { ok: false; error: string };

export async function answerQuestion(claimId: string, key: string, value: unknown, skip = false): Promise<AnswerResult> {
  try {
    const me = await assertClient();
    if (!isUuid(claimId) || typeof key !== 'string' || key.length > 60) return { ok: false, error: 'Requête invalide.' };
    if (!(await rateLimit(`ec-answer:${me.id}`, 600, 3600))) return { ok: false, error: 'Trop de requêtes. Réessayez plus tard.' };
    if (JSON.stringify(value ?? null).length > 20000) return { ok: false, error: 'Réponse trop longue.' };
    return await saveAnswer(me.id, claimId, key, value, Boolean(skip));
  } catch (e) {
    return { ok: false, error: errMessage(e) };
  }
}

export async function removeDraftFileAction(claimId: string, fileId: string): Promise<ActionResult> {
  try {
    const me = await assertClient();
    if (!isUuid(claimId) || !isUuid(fileId)) return fail('Requête invalide.');
    await removeDraftFile(me.id, claimId, fileId);
    return { ok: true };
  } catch (e) {
    return fail(errMessage(e));
  }
}

export async function validateClaimAction(claimId: string, accepted: boolean): Promise<ActionResult> {
  try {
    const me = await assertClient();
    if (!isUuid(claimId)) return fail('Requête invalide.');
    const { validationText } = await getEcSettings();
    if (validationText && !accepted) return fail('Veuillez cocher la case de confirmation.');
    const res = await validateClaim(me.id, claimId);
    if (!res.ok) return fail(res.error, res.missing);
    const c = await getOwnedClaim(me.id, claimId);
    if (c.transmissionState === 'pending') {
      await enqueueJob('transmit_claim', { claimId: c.id }, { dedupKey: `transmit:${c.id}`, claimId: c.id, partnerId: c.partnerId });
      await processSoon();
    }
    revalidatePath('/espace-client', 'layout');
    return { ok: true, message: 'Déclaration enregistrée.' };
  } catch (e) {
    return fail(errMessage(e));
  }
}

export async function abandonDraftAction(claimId: string): Promise<ActionResult> {
  try {
    const me = await assertClient();
    if (!isUuid(claimId)) return fail('Requête invalide.');
    await abandonDraft(me.id, claimId);
    revalidatePath('/espace-client/sinistres');
    return { ok: true, message: 'Brouillon abandonné.' };
  } catch (e) {
    return fail(errMessage(e));
  }
}

/** Réponse du client sur un dossier validé (texte et pièces jointes déjà téléversées). */
export async function replyOnClaim(_: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const me = await assertClient();
    const claimId = str(fd, 'claimId');
    if (!isUuid(claimId)) return fail('Requête invalide.');
    const c = await getOwnedClaim(me.id, claimId);
    if (c.declarationState !== 'validated') return fail('Les échanges sont disponibles après validation de la déclaration.');
    if (!(await rateLimit(`ec-reply:${me.id}`, 60, 3600))) return fail('Trop de messages. Réessayez plus tard.');
    const body = str(fd, 'body').slice(0, 10000);
    const fileIds = [...new Set(fd.getAll('fileId').map(String).filter(isUuid))];
    const requestId = str(fd, 'documentRequestId');
    if (!body && !fileIds.length) return fail('Écrivez un message ou joignez un document.');
    const files = fileIds.length
      ? await db
          .select({ id: clientFiles.id })
          .from(clientFiles)
          .where(and(inArray(clientFiles.id, fileIds), eq(clientFiles.claimId, c.id), eq(clientFiles.clientId, me.id), isNull(clientFiles.messageId), isNull(clientFiles.deletedAt)))
      : [];
    if (files.length !== fileIds.length) return fail('Pièce jointe introuvable.');
    let docRequest: string | null = null;
    if (requestId) {
      if (!isUuid(requestId)) return fail('Requête invalide.');
      const [r] = await db.select().from(claimDocumentRequests).where(and(eq(claimDocumentRequests.id, requestId), eq(claimDocumentRequests.claimId, c.id)));
      if (!r || r.status !== 'open') return fail('Cette demande de document n’est plus ouverte.');
      if (!fileIds.length) return fail('Joignez le document demandé.');
      docRequest = r.id;
      await db.update(clientFiles).set({ documentRequestId: r.id }).where(inArray(clientFiles.id, fileIds));
    }
    await addClientReply(c, body, fileIds, docRequest);
    if (docRequest) {
      await db.update(claimDocumentRequests).set({ status: 'received', receivedAt: new Date() }).where(eq(claimDocumentRequests.id, docRequest));
      await notifyClient(me.id, 'document_received', { reference: c.reference }, { claimId: c.id, link: `/espace-client/sinistres/${c.id}` });
    }
    await processSoon();
    revalidatePath(`/espace-client/sinistres/${c.id}`);
    return { ok: true, message: 'Message envoyé au cabinet.' };
  } catch (e) {
    return fail(errMessage(e));
  }
}

export async function markClaimRead(claimId: string): Promise<void> {
  try {
    const me = await assertClient();
    if (!isUuid(claimId)) return;
    const c = await getOwnedClaim(me.id, claimId);
    await db.update(claimMessages).set({ readByClientAt: new Date() }).where(and(eq(claimMessages.claimId, c.id), isNull(claimMessages.readByClientAt)));
    await db.update(clientNotifications).set({ readAt: new Date() }).where(and(eq(clientNotifications.clientId, me.id), eq(clientNotifications.claimId, c.id), isNull(clientNotifications.readAt)));
  } catch {
    /* sans incidence */
  }
}
