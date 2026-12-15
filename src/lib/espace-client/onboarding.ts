import 'server-only';
/**
 * Finalisation d'une demande gagnée → client : fiche entreprise, compte d'accès, contrat,
 * documents et e-mail de bienvenue, dans une transaction verrouillée sur la demande.
 *
 * Idempotence : une seule ligne client_onboardings par demande (contrainte unique) et un seul
 * contrat par demande (index unique contracts.lead_id). Un double clic, une nouvelle tentative
 * ou une modification ultérieure de la demande ne recrée rien et ne renvoie aucun e-mail.
 * L'envoi est « réservé » par une mise à jour conditionnelle (pending → sending) : deux
 * traitements simultanés ne peuvent pas envoyer deux fois le même e-mail.
 *
 * Sécurité : le mot de passe temporaire est généré par un tirage cryptographique, haché
 * (scrypt) avant enregistrement et n'existe en clair qu'en mémoire, le temps de l'envoi.
 */
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  clientAccounts,
  clientCompanyLinks,
  clientOnboardings,
  clientSessions,
  contractHistory,
  contracts,
  insuredCompanies,
  leadDocuments,
  leadEvents,
  leads,
  partners,
  veilleCompanies,
} from '@/lib/db/schema';
import { hashPassword } from '@/lib/auth/password';
import { FINALIZATION_CHECKS, formatValidity, generateTempPassword, identityMatches, missingFinalization, type FinalizationInput } from './activation';
import { emailConfigured, sendAccountEmailTemplate, type EmailOutcome } from './account-email';
import { ecLog, getEcSettings } from './server';
import { storeFile } from './storage';

export interface FinalizeInput extends FinalizationInput {
  siren: string | null;
  clientPhone: string | null;
  partnerId: string | null;
  productLabel: string | null;
  contractType: string | null;
  expiryDate: string | null;
}

export interface FinalizeFile {
  data: Buffer;
  filename: string;
  contentType: string;
  kind: 'contract_document' | 'attestation' | 'other';
  title: string | null;
}

export type FinalizeResult =
  | { status: 'invalid'; missing: string[] }
  | { status: 'refused'; reason: string }
  | { status: 'already'; onboardingId: string }
  | { status: 'completed'; onboardingId: string; clientId: string; contractId: string; mode: 'new_account' | 'existing_account'; email: EmailOutcome | null; filesStored: number; filesFailed: number }
  | { status: 'identity_check'; onboardingId: string; contractId: string; filesStored: number; filesFailed: number };

const sirenOf = (v: string | null) => {
  const d = (v ?? '').replace(/\s/g, '');
  return /^\d{9}$/.test(d) ? d : null;
};

export async function finalizeWonLead(leadId: string, input: FinalizeInput, userId: string | null, files: FinalizeFile[] = []): Promise<FinalizeResult> {
  const settings = await getEcSettings();
  const email = input.clientEmail.trim().toLowerCase();
  const siren = sirenOf(input.siren);
  // Calcul coûteux hors transaction ; utilisé seulement si un compte est créé.
  const tempPassword = generateTempPassword();
  const tempHash = await hashPassword(tempPassword);
  const now = new Date();
  const tempExpires = new Date(now.getTime() + settings.account.tempPasswordHours * 3600 * 1000);

  const outcome = await db.transaction(async (tx) => {
    const [lead] = await tx.select().from(leads).where(eq(leads.id, leadId)).for('update');
    if (!lead) return { status: 'refused', reason: 'Demande introuvable.' } as const;
    if (lead.anonymizedAt) return { status: 'refused', reason: 'Demande anonymisée.' } as const;
    const [prev] = await tx.select({ id: clientOnboardings.id }).from(clientOnboardings).where(eq(clientOnboardings.leadId, leadId));
    if (prev) return { status: 'already', onboardingId: prev.id } as const;

    const docs = await tx.select({ kind: leadDocuments.kind, status: leadDocuments.status }).from(leadDocuments).where(eq(leadDocuments.leadId, leadId));
    const missing = missingFinalization(input, docs);
    if (missing.length) return { status: 'invalid' as const, missing };
    if (input.partnerId) {
      const [p] = await tx.select({ id: partners.id }).from(partners).where(eq(partners.id, input.partnerId));
      if (!p) return { status: 'invalid' as const, missing: ['Partenaire inconnu'] };
    }

    // Entreprise assurée : retrouvée par SIREN (unique), sinon créée.
    let companyId: string;
    const [byS] = siren ? await tx.select({ id: insuredCompanies.id }).from(insuredCompanies).where(eq(insuredCompanies.siren, siren)) : [];
    if (byS) companyId = byS.id;
    else {
      const [veille] = siren ? await tx.select({ id: veilleCompanies.id }).from(veilleCompanies).where(eq(veilleCompanies.siren, siren)) : [];
      const [c] = await tx
        .insert(insuredCompanies)
        .values({ name: input.companyName.trim().slice(0, 200), siren, siret: lead.siret, postalCode: lead.postalCode, leadId, veilleCompanyId: veille?.id ?? null })
        .returning({ id: insuredCompanies.id });
      companyId = c!.id;
    }

    // Compte client : jamais de doublon ; l'adresse seule ne suffit pas à rattacher.
    const [existing] = await tx.select().from(clientAccounts).where(eq(clientAccounts.email, email));
    let clientId: string | null = null;
    let mode: 'new_account' | 'existing_account';
    let status: 'completed' | 'identity_check';
    if (!existing) {
      const [acc] = await tx
        .insert(clientAccounts)
        .values({
          email,
          firstName: input.clientFirstName.trim().slice(0, 100),
          lastName: input.clientLastName.trim().slice(0, 100),
          phone: input.clientPhone,
          passwordHash: tempHash,
          status: 'active',
          mustChangePassword: true,
          tempPasswordExpiresAt: tempExpires,
          welcomeEmailStatus: 'pending',
          leadId,
          createdById: userId,
        })
        .returning({ id: clientAccounts.id });
      clientId = acc!.id;
      mode = 'new_account';
      status = 'completed';
    } else {
      const linked = await tx
        .select({ siren: insuredCompanies.siren })
        .from(clientCompanyLinks)
        .innerJoin(insuredCompanies, eq(insuredCompanies.id, clientCompanyLinks.companyId))
        .where(eq(clientCompanyLinks.clientId, existing.id));
      const match = identityMatches(
        { firstName: existing.firstName, lastName: existing.lastName, companySirens: linked.map((l) => l.siren).filter((s): s is string => Boolean(s)) },
        { firstName: input.clientFirstName, lastName: input.clientLastName, siren },
      );
      mode = 'existing_account';
      status = match ? 'completed' : 'identity_check';
      clientId = match ? existing.id : null;
    }
    if (clientId) await tx.insert(clientCompanyLinks).values({ clientId, companyId, role: 'Souscripteur' }).onConflictDoNothing();

    const [contract] = await tx
      .insert(contracts)
      .values({
        companyId,
        clientId,
        partnerId: input.partnerId,
        number: input.contractNumber.trim().slice(0, 100),
        insurerName: input.insurerName.trim().slice(0, 200),
        productLabel: input.productLabel?.slice(0, 200) ?? null,
        contractType: input.contractType?.slice(0, 100) ?? null,
        status: 'Validé par l’assureur',
        effectiveDate: input.effectiveDate,
        expiryDate: input.expiryDate,
        source: 'manual',
        leadId,
      })
      .onConflictDoNothing()
      .returning({ id: contracts.id });
    if (!contract) throw new Error('Un contrat est déjà rattaché à cette demande.');
    await tx.insert(contractHistory).values({ contractId: contract.id, source: 'finalisation', userId, changes: { number: { from: null, to: input.contractNumber.trim() } } });

    const finalization = Object.fromEntries(FINALIZATION_CHECKS.map((c) => [c.key, { at: now.toISOString(), by: userId }]));
    await tx.update(leads).set({ status: 'won', finalization, lastActivityAt: now, updatedAt: now }).where(eq(leads.id, leadId));
    const who =
      mode === 'new_account'
        ? `Compte client créé pour ${email}.`
        : status === 'completed'
          ? `Contrat rattaché au compte client existant ${email}.`
          : `Un compte existe déjà pour ${email} sans concordance d’identité suffisante : rattachement à confirmer par le cabinet.`;
    await tx.insert(leadEvents).values({
      leadId,
      type: 'status_changed',
      fromStatus: lead.status,
      toStatus: 'won',
      note: `Contrat n° ${input.contractNumber.trim()} (${input.insurerName.trim()}) finalisé : conditions attestées (${FINALIZATION_CHECKS.map((c) => c.label.toLowerCase()).join(', ')}). ${who}`,
      userId,
    });
    const [ob] = await tx
      .insert(clientOnboardings)
      .values({
        leadId,
        clientId: clientId ?? existing?.id ?? null,
        companyId,
        contractId: contract.id,
        mode,
        status,
        emailKind: mode === 'new_account' ? 'welcome' : 'contract_added',
        emailStatus: 'pending',
        createdById: userId,
      })
      .returning({ id: clientOnboardings.id });
    return { status, onboardingId: ob!.id, clientId, companyId, contractId: contract.id, mode } as const;
  });

  if (outcome.status === 'invalid' || outcome.status === 'refused' || outcome.status === 'already') return outcome;

  // Documents destinés au client : rattachés au contrat (et au client s'il est confirmé).
  let filesStored = 0;
  let filesFailed = 0;
  for (const f of files) {
    try {
      await storeFile(
        {
          kind: f.kind,
          clientId: outcome.clientId,
          companyId: outcome.companyId,
          contractId: outcome.contractId,
          claimId: null,
          title: f.title,
          filename: f.filename,
          contentType: f.contentType,
          uploadedBy: 'staff',
          uploadedByUserId: userId,
          visibleToClient: true,
          validFrom: null,
          validUntil: null,
        },
        f.data,
      );
      filesStored++;
    } catch (err) {
      filesFailed++;
      await ecLog('error', 'finalisation', `Document « ${f.filename} » non enregistré`, { data: { leadId, error: String(err) } });
    }
  }

  await ecLog('info', 'finalisation', `Demande finalisée : ${outcome.mode === 'new_account' ? 'compte créé' : outcome.status === 'completed' ? 'contrat rattaché au compte existant' : 'identité à confirmer'}`, {
    data: { leadId, onboardingId: outcome.onboardingId, contractId: outcome.contractId, clientId: outcome.clientId, by: userId },
  });

  if (outcome.status === 'identity_check') return { status: 'identity_check', onboardingId: outcome.onboardingId, contractId: outcome.contractId, filesStored, filesFailed };

  const sent = await sendOnboardingEmail(outcome.onboardingId, outcome.mode === 'new_account' ? tempPassword : null);
  return { status: 'completed', onboardingId: outcome.onboardingId, clientId: outcome.clientId!, contractId: outcome.contractId, mode: outcome.mode, email: sent, filesStored, filesFailed };
}

/**
 * Envoie l'e-mail d'une finalisation, une seule fois : la ligne passe de « pending » (ou
 * « failed » / « not_configured » lors d'une relance) à « sending » de façon atomique.
 * Pour un nouveau compte, le mot de passe est fourni par l'appelant (jamais relu en base).
 */
async function sendOnboardingEmail(onboardingId: string, tempPassword: string | null, retry = false): Promise<EmailOutcome | null> {
  const [claim] = await db
    .update(clientOnboardings)
    .set({ emailStatus: 'sending', emailAttempts: sql`${clientOnboardings.emailAttempts} + 1`, updatedAt: new Date() })
    .where(
      and(
        eq(clientOnboardings.id, onboardingId),
        eq(clientOnboardings.status, 'completed'),
        retry ? inArray(clientOnboardings.emailStatus, ['failed', 'not_configured']) : eq(clientOnboardings.emailStatus, 'pending'),
      ),
    )
    .returning();
  if (!claim || !claim.clientId) return null;
  const [acc] = await db.select().from(clientAccounts).where(eq(clientAccounts.id, claim.clientId));
  const [contract] = claim.contractId ? await db.select().from(contracts).where(eq(contracts.id, claim.contractId)) : [];
  if (!acc) return null;
  const settings = await getEcSettings();
  const vars = {
    prenom: acc.firstName ?? '',
    nom: acc.lastName ?? '',
    email: acc.email,
    contrat: contract?.number ? `n° ${contract.number}` : '',
    assureur: contract?.insurerName ?? '',
    validite: formatValidity(settings.account.tempPasswordHours),
  };
  let result: EmailOutcome;
  if (claim.emailKind === 'welcome') {
    if (!tempPassword) result = { status: 'failed', error: 'Mot de passe temporaire indisponible : utilisez « Renvoyer l’invitation ».' };
    else result = await sendAccountEmailTemplate(acc.email, 'account_welcome', { ...vars, mot_de_passe: tempPassword });
  } else if (acc.status !== 'active') result = { status: 'failed', error: 'Compte client suspendu : e-mail non envoyé.' };
  else result = await sendAccountEmailTemplate(acc.email, 'contract_added', vars);
  const at = new Date();
  await db
    .update(clientOnboardings)
    .set({ emailStatus: result.status, emailSentAt: result.status === 'sent' ? at : claim.emailSentAt, emailError: 'error' in result ? result.error : null, updatedAt: at })
    .where(eq(clientOnboardings.id, onboardingId));
  if (claim.emailKind === 'welcome') {
    await db
      .update(clientAccounts)
      .set({ welcomeEmailStatus: result.status, welcomeEmailSentAt: result.status === 'sent' ? at : acc.welcomeEmailSentAt, welcomeEmailError: 'error' in result ? result.error : null, updatedAt: at })
      .where(eq(clientAccounts.id, acc.id));
  }
  await ecLog(result.status === 'sent' ? 'info' : 'warning', 'finalisation', `E-mail ${claim.emailKind === 'welcome' ? 'de bienvenue' : 'de nouveau contrat'} : ${result.status}`, {
    data: { onboardingId, clientId: acc.id, ...('error' in result ? { error: result.error } : {}) },
  });
  return result;
}

export type AdminAccessResult = { ok: true; email: EmailOutcome } | { ok: false; message: string };

/**
 * Nouveau mot de passe temporaire et envoi au client. « invite » : renvoi de l'invitation
 * (le client n'a pas encore choisi son mot de passe) ; « reset » : réinitialisation de l'accès.
 * Rien n'est modifié si l'envoi d'e-mails n'est pas configuré ; en cas d'échec d'une
 * réinitialisation, l'ancien mot de passe est rétabli.
 */
export async function issueTemporaryAccess(clientId: string, kind: 'invite' | 'reset', userId: string | null): Promise<AdminAccessResult> {
  if (!emailConfigured()) return { ok: false, message: 'L’envoi d’e-mails n’est pas configuré : aucun mot de passe n’a été modifié.' };
  const [acc] = await db.select().from(clientAccounts).where(eq(clientAccounts.id, clientId));
  if (!acc) return { ok: false, message: 'Compte inconnu.' };
  if (acc.status === 'suspended') return { ok: false, message: 'Compte suspendu : réactivez-le d’abord.' };
  if (acc.status === 'pending') return { ok: false, message: 'Compte créé manuellement et non activé : utilisez le lien d’activation.' };
  if (kind === 'invite' && !acc.mustChangePassword) return { ok: false, message: 'Le client a déjà choisi son mot de passe : utilisez « Réinitialiser l’accès ».' };
  const settings = await getEcSettings();
  const temp = generateTempPassword();
  const hash = await hashPassword(temp);
  const expires = new Date(Date.now() + settings.account.tempPasswordHours * 3600 * 1000);
  // Réservation atomique : empêche deux envois simultanés (double clic).
  const [locked] = await db
    .update(clientAccounts)
    .set({ passwordHash: hash, mustChangePassword: true, tempPasswordExpiresAt: expires, welcomeEmailStatus: 'sending', updatedAt: new Date() })
    .where(and(eq(clientAccounts.id, clientId), ne(clientAccounts.welcomeEmailStatus, 'sending'), eq(clientAccounts.status, 'active')))
    .returning({ id: clientAccounts.id });
  if (!locked) return { ok: false, message: 'Un envoi est déjà en cours pour ce compte. Patientez quelques instants.' };
  const vars = { prenom: acc.firstName ?? '', nom: acc.lastName ?? '', email: acc.email, mot_de_passe: temp, validite: formatValidity(settings.account.tempPasswordHours) };
  const result = await sendAccountEmailTemplate(acc.email, kind === 'invite' ? 'account_welcome' : 'account_reset', vars);
  const at = new Date();
  if (result.status === 'sent') {
    await db.update(clientAccounts).set({ welcomeEmailStatus: 'sent', welcomeEmailSentAt: at, welcomeEmailError: null, updatedAt: at }).where(eq(clientAccounts.id, clientId));
    await db.delete(clientSessions).where(eq(clientSessions.clientId, clientId));
    await db
      .update(clientOnboardings)
      .set({ emailStatus: 'sent', emailSentAt: at, emailError: null, updatedAt: at })
      .where(and(eq(clientOnboardings.clientId, clientId), eq(clientOnboardings.emailKind, 'welcome'), ne(clientOnboardings.emailStatus, 'sent')));
  } else if (kind === 'reset') {
    // Échec : l'ancien accès reste valable.
    await db
      .update(clientAccounts)
      .set({ passwordHash: acc.passwordHash, mustChangePassword: acc.mustChangePassword, tempPasswordExpiresAt: acc.tempPasswordExpiresAt, welcomeEmailStatus: acc.welcomeEmailStatus, updatedAt: at })
      .where(eq(clientAccounts.id, clientId));
  } else {
    await db.update(clientAccounts).set({ welcomeEmailStatus: result.status, welcomeEmailError: 'error' in result ? result.error : null, updatedAt: at }).where(eq(clientAccounts.id, clientId));
  }
  await ecLog(result.status === 'sent' ? 'info' : 'warning', 'compte', `${kind === 'invite' ? 'Invitation renvoyée' : 'Accès réinitialisé'} : ${result.status}`, { data: { clientId, by: userId } });
  return { ok: true, email: result };
}

/** Relance de l'e-mail d'une finalisation (nouveau contrat) ; bienvenue → nouvelle invitation. */
export async function retryOnboardingEmail(onboardingId: string, userId: string | null): Promise<AdminAccessResult> {
  const [ob] = await db.select().from(clientOnboardings).where(eq(clientOnboardings.id, onboardingId));
  if (!ob || !ob.clientId) return { ok: false, message: 'Finalisation inconnue.' };
  if (ob.status !== 'completed') return { ok: false, message: 'Rattachement à confirmer avant tout envoi.' };
  if (ob.emailStatus === 'sent') return { ok: false, message: 'E-mail déjà envoyé.' };
  if (ob.emailKind === 'welcome') return issueTemporaryAccess(ob.clientId, 'invite', userId);
  if (!emailConfigured()) return { ok: false, message: 'L’envoi d’e-mails n’est pas configuré.' };
  const r = await sendOnboardingEmail(onboardingId, null, true);
  return r ? { ok: true, email: r } : { ok: false, message: 'Envoi déjà en cours ou effectué.' };
}

/** Confirmation par le cabinet que le compte existant appartient bien au client de la demande. */
export async function confirmOnboardingIdentity(onboardingId: string, userId: string | null): Promise<AdminAccessResult> {
  const ob = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(clientOnboardings).where(eq(clientOnboardings.id, onboardingId)).for('update');
    if (!row || row.status !== 'identity_check' || !row.clientId || !row.contractId || !row.companyId) return null;
    await tx.insert(clientCompanyLinks).values({ clientId: row.clientId, companyId: row.companyId, role: 'Souscripteur' }).onConflictDoNothing();
    await tx.update(contracts).set({ clientId: row.clientId, updatedAt: new Date() }).where(eq(contracts.id, row.contractId));
    await tx.update(clientOnboardings).set({ status: 'completed', updatedAt: new Date() }).where(eq(clientOnboardings.id, onboardingId));
    await tx.insert(leadEvents).values({ leadId: row.leadId, type: 'note', note: 'Identité confirmée par le cabinet : contrat rattaché au compte client existant.', userId });
    return row;
  });
  if (!ob) return { ok: false, message: 'Aucun rattachement à confirmer.' };
  await ecLog('info', 'finalisation', 'Identité confirmée : contrat rattaché au compte existant', { data: { onboardingId, by: userId } });
  const r = await sendOnboardingEmail(onboardingId, null);
  return { ok: true, email: r ?? { status: 'failed', error: 'E-mail non envoyé.' } };
}

/** Le cabinet indique que le compte existant n'est pas celui du client : rien n'est rattaché. */
export async function rejectOnboardingIdentity(onboardingId: string, userId: string | null): Promise<boolean> {
  const [ob] = await db
    .update(clientOnboardings)
    .set({ status: 'identity_rejected', clientId: null, emailStatus: 'none', updatedAt: new Date() })
    .where(and(eq(clientOnboardings.id, onboardingId), eq(clientOnboardings.status, 'identity_check')))
    .returning();
  if (!ob) return false;
  await db.insert(leadEvents).values({
    leadId: ob.leadId,
    type: 'note',
    note: 'Rattachement au compte existant refusé par le cabinet : le contrat reste lié à l’entreprise, sans compte client. Créez un accès avec une autre adresse e-mail.',
    userId,
  });
  await ecLog('info', 'finalisation', 'Rattachement refusé par le cabinet', { data: { onboardingId, by: userId } });
  return true;
}
