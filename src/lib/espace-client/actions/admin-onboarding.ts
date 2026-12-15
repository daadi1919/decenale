'use server';
/**
 * Back-office : finalisation d'une demande gagnée (création ou rattachement du client) et
 * gestion de l'accès des comptes (invitation, réinitialisation). Droits vérifiés côté serveur :
 * suivi des demandes (leads:write) et gestion des clients et contrats de l'espace client.
 */
import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/lib/admin/action-result';
import { assertPermission, AuthError } from '@/lib/auth/session';
import { FINALIZATION_CHECKS, EMAIL_STATUS_LABELS } from '../activation';
import type { EmailOutcome } from '../account-email';
import { FILE_MIMES, PLATFORM_MAX_UPLOAD_MB } from '../config';
import { hasEc } from '../server';
import { checkUpload } from '../uploads';
import { confirmOnboardingIdentity, finalizeWonLead, issueTemporaryAccess, rejectOnboardingIdentity, retryOnboardingEmail, type FinalizeFile } from '../onboarding';
import { done, fail, guard, isUuid, opt, str } from './admin-common';

const dateOrNull = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

function emailMessage(e: EmailOutcome | null): string {
  if (!e) return '';
  if (e.status === 'sent') return ' E-mail envoyé au client.';
  return ` E-mail non envoyé (${EMAIL_STATUS_LABELS[e.status]?.label.toLowerCase() ?? e.status}) : relancez l’envoi depuis la fiche une fois le problème corrigé.`;
}

export async function finalizeLeadAction(leadId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  let user;
  try {
    user = await assertPermission('leads:write');
  } catch (e) {
    return fail(e instanceof AuthError ? e.message : 'Non autorisé.');
  }
  if (!(await hasEc(user, 'ec:clients')) || !(await hasEc(user, 'ec:contracts'))) return fail('Droits « comptes clients » et « contrats » de l’espace client requis.');
  if (!isUuid(leadId)) return fail('Demande inconnue.');
  const partnerId = opt(fd, 'partnerId');
  if (partnerId && !isUuid(partnerId)) return fail('Partenaire inconnu.');

  const files: FinalizeFile[] = [];
  for (const [field, kind] of [
    ['contractFile', 'contract_document'],
    ['attestationFile', 'attestation'],
  ] as const) {
    const f = fd.get(field);
    if (!(f instanceof File) || !f.size) continue;
    const buf = Buffer.from(await f.arrayBuffer());
    const check = checkUpload(buf, f.name, { allowedTypes: [...FILE_MIMES], maxBytes: PLATFORM_MAX_UPLOAD_MB * 1024 * 1024 });
    if (!check.ok) return fail(`${kind === 'attestation' ? 'Attestation' : 'Contrat'} : ${check.error}`);
    files.push({ data: buf, filename: check.filename, contentType: check.mime, kind, title: kind === 'attestation' ? 'Attestation d’assurance' : 'Contrat signé' });
  }

  const r = await finalizeWonLead(
    leadId,
    {
      checks: Object.fromEntries(FINALIZATION_CHECKS.map((c) => [c.key, fd.get(`check_${c.key}`) === 'on'])),
      contractNumber: str(fd, 'contractNumber'),
      insurerName: str(fd, 'insurerName'),
      effectiveDate: dateOrNull(str(fd, 'effectiveDate')),
      expiryDate: dateOrNull(str(fd, 'expiryDate')),
      productLabel: opt(fd, 'productLabel'),
      contractType: opt(fd, 'contractType'),
      partnerId,
      clientEmail: str(fd, 'clientEmail'),
      clientFirstName: str(fd, 'clientFirstName'),
      clientLastName: str(fd, 'clientLastName'),
      clientPhone: opt(fd, 'clientPhone')?.replace(/[^\d+ .()-]/g, '').slice(0, 30) ?? null,
      companyName: str(fd, 'companyName'),
      siren: opt(fd, 'siren'),
    },
    user.id,
    files,
  );
  revalidatePath(`/admin/demandes/${leadId}`);
  revalidatePath('/admin/demandes');
  revalidatePath('/admin/espace-client/clients');
  if (r.status === 'invalid') return fail('Le statut « Gagné » ne peut pas encore être appliqué.', r.missing.map((m) => `Manquant : ${m}`));
  if (r.status === 'refused') return fail(r.reason);
  if (r.status === 'already') return done('Cette demande est déjà finalisée : rien n’a été recréé ni renvoyé.');
  const filesNote = r.filesFailed ? ` ${r.filesFailed} document(s) non enregistré(s) : ajoutez-les depuis la fiche du contrat.` : '';
  if (r.status === 'identity_check')
    return done(`Demande gagnée et contrat enregistré. Un compte existe déjà avec cette adresse : confirmez qu’il s’agit bien du même client avant tout rattachement.${filesNote}`);
  return done(
    `${r.mode === 'new_account' ? 'Demande gagnée : compte client créé et contrat rattaché.' : 'Demande gagnée : contrat rattaché au compte client existant (mot de passe inchangé).'}${emailMessage(r.email)}${filesNote}`,
  );
}

const refreshClient = (clientId?: string | null) => {
  revalidatePath('/admin/espace-client/clients');
  if (clientId) revalidatePath(`/admin/espace-client/clients/${clientId}`);
};

export async function resendInvitationAction(clientId: string): Promise<ActionResult> {
  const g = await guard('ec:clients');
  if ('error' in g) return g.error;
  if (!isUuid(clientId)) return fail('Compte inconnu.');
  const r = await issueTemporaryAccess(clientId, 'invite', g.user.id);
  refreshClient(clientId);
  if (!r.ok) return fail(r.message);
  return r.email.status === 'sent' ? done('Nouvelle invitation envoyée : l’ancien mot de passe temporaire n’est plus valable.') : fail(`Invitation non envoyée.${emailMessage(r.email)}`);
}

export async function resetAccessAction(clientId: string): Promise<ActionResult> {
  const g = await guard('ec:clients');
  if ('error' in g) return g.error;
  if (!isUuid(clientId)) return fail('Compte inconnu.');
  const r = await issueTemporaryAccess(clientId, 'reset', g.user.id);
  refreshClient(clientId);
  if (!r.ok) return fail(r.message);
  return r.email.status === 'sent'
    ? done('Accès réinitialisé : un mot de passe temporaire a été envoyé et les sessions ouvertes ont été fermées.')
    : fail(`Réinitialisation annulée, l’accès actuel reste valable.${emailMessage(r.email)}`);
}

export async function retryOnboardingEmailAction(onboardingId: string, leadId: string): Promise<ActionResult> {
  const g = await guard('ec:clients');
  if ('error' in g) return g.error;
  if (!isUuid(onboardingId)) return fail('Finalisation inconnue.');
  const r = await retryOnboardingEmail(onboardingId, g.user.id);
  refreshClient();
  if (isUuid(leadId)) revalidatePath(`/admin/demandes/${leadId}`);
  if (!r.ok) return fail(r.message);
  return r.email.status === 'sent' ? done('E-mail envoyé.') : fail(`E-mail non envoyé.${emailMessage(r.email)}`);
}

export async function confirmIdentityAction(onboardingId: string, leadId: string): Promise<ActionResult> {
  const g = await guard('ec:clients');
  if ('error' in g) return g.error;
  if (!isUuid(onboardingId)) return fail('Finalisation inconnue.');
  const r = await confirmOnboardingIdentity(onboardingId, g.user.id);
  refreshClient();
  if (isUuid(leadId)) revalidatePath(`/admin/demandes/${leadId}`);
  if (!r.ok) return fail(r.message);
  return done(`Contrat rattaché au compte existant (mot de passe inchangé).${emailMessage(r.email)}`);
}

export async function rejectIdentityAction(onboardingId: string, leadId: string): Promise<ActionResult> {
  const g = await guard('ec:clients');
  if ('error' in g) return g.error;
  if (!isUuid(onboardingId)) return fail('Finalisation inconnue.');
  const ok = await rejectOnboardingIdentity(onboardingId, g.user.id);
  if (isUuid(leadId)) revalidatePath(`/admin/demandes/${leadId}`);
  return ok ? done('Rattachement refusé : aucun compte n’a été modifié.') : fail('Aucun rattachement à refuser.');
}
