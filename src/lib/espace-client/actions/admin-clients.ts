'use server';
/**
 * Back-office : comptes clients, entreprises assurées, références chez les partenaires,
 * contrats et documents. Un prospect ou un lead ne devient jamais client automatiquement :
 * le rapprochement est une action explicite du cabinet.
 */
import { and, count, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { claims, clientAccounts, clientCompanyLinks, clientFiles, contractHistory, contracts, insuredCompanies, partnerExternalRefs, partnerProducts, veilleCompanies } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { destroyOtherClientSessions, issueClientToken } from '../client-auth';
import { sendAccountEmail } from '../notify';
import { enqueueJob } from '../processing';
import { ecLog, siteBaseUrl } from '../server';
import { storeFile } from '../storage';
import { checkUpload } from '../uploads';
import { FILE_MIMES, PLATFORM_MAX_UPLOAD_MB } from '../config';
import { bool, done, fail, guard, isUuid, opt, processAfterResponse, refresh, str } from './admin-common';

const emailSchema = z.email().max(254).transform((v) => v.trim().toLowerCase());
const sirenOf = (v: string | null) => {
  const d = (v ?? '').replace(/\s/g, '');
  return /^\d{9}$/.test(d) ? d : null;
};
const dateOrNull = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

async function activationMessage(clientId: string, email: string): Promise<string> {
  const token = await issueClientToken(clientId, 'activation');
  const link = `${siteBaseUrl()}/espace-client/activation/${token}`;
  const sent = await sendAccountEmail(email, 'Activez votre espace client', [
    'Bonjour,',
    '',
    'Le cabinet a créé votre espace client. Pour l’activer et choisir votre mot de passe :',
    link,
    '',
    'Ce lien est valable 72 heures.',
  ]);
  return sent ? `Lien d’activation envoyé par e-mail à ${email}.` : `E-mail non envoyé (envoi d’e-mails non configuré). Lien d’activation à transmettre au client, valable 72 h : ${link}`;
}

/* ───────────── Comptes clients ───────────── */

export async function createClientAccount(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:clients');
  if ('error' in g) return g.error;
  const parsed = emailSchema.safeParse(fd.get('email'));
  if (!parsed.success) return fail('Adresse e-mail invalide.');
  const firstName = str(fd, 'firstName').slice(0, 100);
  const lastName = str(fd, 'lastName').slice(0, 100);
  if (!firstName || !lastName) return fail('Nom et prénom requis.');
  const [exists] = await db.select({ id: clientAccounts.id }).from(clientAccounts).where(eq(clientAccounts.email, parsed.data));
  if (exists) return fail('Un compte client existe déjà avec cette adresse.');
  const leadId = opt(fd, 'leadId');
  if (leadId && !isUuid(leadId)) return fail('Demande inconnue.');
  const companyId = opt(fd, 'companyId');
  if (companyId && !isUuid(companyId)) return fail('Entreprise inconnue.');
  const newCompany = str(fd, 'companyName').slice(0, 200);
  const siren = sirenOf(opt(fd, 'siren'));
  if (str(fd, 'siren') && !siren) return fail('SIREN invalide (9 chiffres).');

  const id = await db.transaction(async (tx) => {
    const [acc] = await tx
      .insert(clientAccounts)
      .values({ email: parsed.data, firstName, lastName, phone: opt(fd, 'phone'), status: 'pending', leadId, createdById: g.user.id, notes: str(fd, 'notes').slice(0, 5000) })
      .returning({ id: clientAccounts.id });
    let cid = companyId;
    if (!cid && newCompany) {
      const [existing] = siren ? await tx.select({ id: insuredCompanies.id }).from(insuredCompanies).where(eq(insuredCompanies.siren, siren)) : [];
      if (existing) cid = existing.id;
      else {
        const [veille] = siren ? await tx.select({ id: veilleCompanies.id }).from(veilleCompanies).where(eq(veilleCompanies.siren, siren)) : [];
        const [c] = await tx.insert(insuredCompanies).values({ name: newCompany, siren, leadId, veilleCompanyId: veille?.id ?? null }).returning({ id: insuredCompanies.id });
        cid = c!.id;
      }
    }
    if (cid) await tx.insert(clientCompanyLinks).values({ clientId: acc!.id, companyId: cid, role: opt(fd, 'role') }).onConflictDoNothing();
    return acc!.id;
  });
  const emailReady = Boolean(process.env.RESEND_API_KEY && process.env.NOTIFY_FROM_EMAIL);
  const msg =
    bool(fd, 'sendActivation') && emailReady
      ? await activationMessage(id, parsed.data)
      : 'Compte créé (en attente d’activation). Générez le lien d’activation depuis la fiche du client.';
  await ecLog('info', 'client', `Compte client créé : ${parsed.data}`, { data: { clientId: id, by: g.user.email } });
  refresh('/admin/espace-client/clients');
  return done(msg, id);
}

export async function updateClientAccount(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:clients');
  if ('error' in g) return g.error;
  const id = str(fd, 'id');
  if (!isUuid(id)) return fail('Compte inconnu.');
  const firstName = str(fd, 'firstName').slice(0, 100);
  const lastName = str(fd, 'lastName').slice(0, 100);
  if (!firstName || !lastName) return fail('Nom et prénom requis.');
  await db.update(clientAccounts).set({ firstName, lastName, phone: opt(fd, 'phone'), notes: str(fd, 'notes').slice(0, 5000), updatedAt: new Date() }).where(eq(clientAccounts.id, id));
  refresh(`/admin/espace-client/clients/${id}`);
  return done('Compte enregistré.');
}

export async function sendActivationLink(id: string): Promise<ActionResult> {
  const g = await guard('ec:clients');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Compte inconnu.');
  const [acc] = await db.select().from(clientAccounts).where(eq(clientAccounts.id, id));
  if (!acc) return fail('Compte inconnu.');
  if (acc.status !== 'pending') return fail('Le compte est déjà activé (le client peut réinitialiser son mot de passe).');
  return done(await activationMessage(acc.id, acc.email));
}

export async function setClientStatus(id: string, status: 'active' | 'suspended', reason = ''): Promise<ActionResult> {
  const g = await guard('ec:clients');
  if ('error' in g) return g.error;
  if (!isUuid(id) || (status !== 'active' && status !== 'suspended')) return fail('Requête invalide.');
  const [acc] = await db.select().from(clientAccounts).where(eq(clientAccounts.id, id));
  if (!acc) return fail('Compte inconnu.');
  if (status === 'active' && !acc.passwordHash) return fail('Ce compte n’a pas encore été activé par le client : envoyez un lien d’activation.');
  await db
    .update(clientAccounts)
    .set({ status, suspendedReason: status === 'suspended' ? String(reason).slice(0, 500) || null : null, updatedAt: new Date() })
    .where(eq(clientAccounts.id, id));
  if (status === 'suspended') await destroyOtherClientSessions(id);
  await ecLog('info', 'client', `Compte ${status === 'suspended' ? 'suspendu' : 'réactivé'} : ${acc.email}`, { data: { clientId: id, by: g.user.email } });
  refresh(`/admin/espace-client/clients/${id}`, '/admin/espace-client/clients');
  return done(status === 'suspended' ? 'Compte suspendu : les sessions ont été fermées.' : 'Compte réactivé.');
}

export async function linkCompany(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:clients');
  if ('error' in g) return g.error;
  const clientId = str(fd, 'clientId');
  const companyId = str(fd, 'companyId');
  if (!isUuid(clientId) || !isUuid(companyId)) return fail('Sélection invalide.');
  await db.insert(clientCompanyLinks).values({ clientId, companyId, role: opt(fd, 'role') }).onConflictDoNothing();
  refresh(`/admin/espace-client/clients/${clientId}`, `/admin/espace-client/entreprises/${companyId}`);
  return done('Entreprise rattachée.');
}

export async function unlinkCompany(clientId: string, companyId: string): Promise<ActionResult> {
  const g = await guard('ec:clients');
  if ('error' in g) return g.error;
  if (!isUuid(clientId) || !isUuid(companyId)) return fail('Sélection invalide.');
  await db.delete(clientCompanyLinks).where(and(eq(clientCompanyLinks.clientId, clientId), eq(clientCompanyLinks.companyId, companyId)));
  refresh(`/admin/espace-client/clients/${clientId}`, `/admin/espace-client/entreprises/${companyId}`);
  return done('Rattachement supprimé.');
}

/* ───────────── Entreprises assurées ───────────── */

export async function saveCompany(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:clients');
  if ('error' in g) return g.error;
  const id = opt(fd, 'id');
  const v = {
    name: str(fd, 'name').slice(0, 200),
    siren: sirenOf(opt(fd, 'siren')),
    siret: str(fd, 'siret').replace(/\s/g, '').slice(0, 14) || null,
    address: opt(fd, 'address'),
    postalCode: opt(fd, 'postalCode'),
    city: opt(fd, 'city'),
    representative: opt(fd, 'representative'),
    notes: str(fd, 'notes').slice(0, 5000),
  };
  if (v.name.length < 2) return fail('Raison sociale requise.');
  if (str(fd, 'siren') && !v.siren) return fail('SIREN invalide (9 chiffres).');
  if (v.siren) {
    const [dup] = await db.select({ id: insuredCompanies.id }).from(insuredCompanies).where(eq(insuredCompanies.siren, v.siren));
    if (dup && dup.id !== id) return fail('Une entreprise assurée existe déjà avec ce SIREN.');
  }
  const [veille] = v.siren ? await db.select({ id: veilleCompanies.id }).from(veilleCompanies).where(eq(veilleCompanies.siren, v.siren)) : [];
  if (id) {
    if (!isUuid(id)) return fail('Entreprise inconnue.');
    await db.update(insuredCompanies).set({ ...v, veilleCompanyId: veille?.id ?? null, updatedAt: new Date() }).where(eq(insuredCompanies.id, id));
    refresh(`/admin/espace-client/entreprises/${id}`);
    return done('Entreprise enregistrée.');
  }
  const leadId = opt(fd, 'leadId');
  const [row] = await db
    .insert(insuredCompanies)
    .values({ ...v, veilleCompanyId: veille?.id ?? null, leadId: leadId && isUuid(leadId) ? leadId : null })
    .returning({ id: insuredCompanies.id });
  refresh('/admin/espace-client/entreprises');
  return done('Entreprise créée.', row!.id);
}

/* ───────────── Références chez les partenaires ───────────── */

export async function addExternalRef(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:contracts');
  if ('error' in g) return g.error;
  const partnerId = str(fd, 'partnerId');
  const clientId = opt(fd, 'clientId');
  const companyId = opt(fd, 'companyId');
  const externalId = str(fd, 'externalId').slice(0, 200);
  if (!isUuid(partnerId) || (!clientId && !companyId) || (clientId && !isUuid(clientId)) || (companyId && !isUuid(companyId))) return fail('Sélection invalide.');
  if (!externalId) return fail('Identifiant chez le partenaire requis.');
  await db.insert(partnerExternalRefs).values({ partnerId, clientId, companyId, externalId }).onConflictDoNothing();
  refresh(clientId ? `/admin/espace-client/clients/${clientId}` : `/admin/espace-client/entreprises/${companyId}`);
  return done('Référence enregistrée.');
}

export async function removeExternalRef(id: string): Promise<ActionResult> {
  const g = await guard('ec:contracts');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Référence inconnue.');
  await db.delete(partnerExternalRefs).where(eq(partnerExternalRefs.id, id));
  refresh();
  return done('Référence supprimée.');
}

export async function syncContractsNow(refId: string): Promise<ActionResult> {
  const g = await guard('ec:contracts');
  if ('error' in g) return g.error;
  if (!isUuid(refId)) return fail('Référence inconnue.');
  const [ref] = await db.select().from(partnerExternalRefs).where(eq(partnerExternalRefs.id, refId));
  if (!ref) return fail('Référence inconnue.');
  const jobId = await enqueueJob('sync_contracts', { partnerId: ref.partnerId, refId }, { dedupKey: `sync_contracts:${ref.partnerId}:${refId}`, partnerId: ref.partnerId, createdById: g.user.id });
  if (!jobId) return fail('Une synchronisation est déjà programmée.');
  processAfterResponse(jobId);
  return done('Synchronisation lancée : le résultat apparaîtra dans les journaux.');
}

/* ───────────── Contrats ───────────── */

export async function saveContract(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:contracts');
  if ('error' in g) return g.error;
  const id = opt(fd, 'id');
  const companyId = str(fd, 'companyId');
  if (!isUuid(companyId)) return fail('Entreprise assurée requise.');
  const ids = ['clientId', 'partnerId', 'productId'].map((k) => opt(fd, k));
  if (ids.some((x) => x && !isUuid(x))) return fail('Sélection invalide.');
  const [clientId, partnerId, productId] = ids as [string | null, string | null, string | null];
  if (productId) {
    const [p] = await db.select({ partnerId: partnerProducts.partnerId }).from(partnerProducts).where(eq(partnerProducts.id, productId));
    if (!p || (partnerId && p.partnerId !== partnerId)) return fail('Le produit ne correspond pas au partenaire choisi.');
  }
  // Garanties saisies telles qu'elles figurent au contrat : « libellé | plafond | franchise ».
  const guarantees = str(fd, 'guarantees')
    .split(/\r?\n/)
    .map((l) => l.split('|').map((s) => s.trim()))
    .filter((p) => p[0])
    .slice(0, 50)
    .map(([label, ceiling, deductible]) => ({ label: label!.slice(0, 200), ceiling: ceiling || null, deductible: deductible || null }));
  const values = {
    companyId,
    clientId,
    partnerId,
    productId,
    externalId: opt(fd, 'externalId'),
    number: opt(fd, 'number'),
    insurerName: opt(fd, 'insurerName'),
    productLabel: opt(fd, 'productLabel'),
    contractType: opt(fd, 'contractType'),
    status: opt(fd, 'status'),
    effectiveDate: dateOrNull(str(fd, 'effectiveDate')),
    expiryDate: dateOrNull(str(fd, 'expiryDate')),
    activities: str(fd, 'activities')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 100),
    guarantees,
  };
  if (partnerId && values.externalId) {
    const [dup] = await db.select({ id: contracts.id }).from(contracts).where(and(eq(contracts.partnerId, partnerId), eq(contracts.externalId, values.externalId)));
    if (dup && dup.id !== id) return fail('Un contrat existe déjà avec cet identifiant chez ce partenaire.');
  }
  if (id) {
    if (!isUuid(id)) return fail('Contrat inconnu.');
    const [before] = await db.select().from(contracts).where(eq(contracts.id, id));
    if (!before) return fail('Contrat inconnu.');
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const [k, v] of Object.entries(values)) {
      const b = (before as unknown as Record<string, unknown>)[k];
      if (JSON.stringify(b ?? null) !== JSON.stringify(v ?? null)) changes[k] = { from: b ?? null, to: v };
    }
    await db.update(contracts).set({ ...values, updatedAt: new Date() }).where(eq(contracts.id, id));
    if (Object.keys(changes).length) await db.insert(contractHistory).values({ contractId: id, source: 'staff', userId: g.user.id, changes });
    refresh(`/admin/espace-client/contrats/${id}`);
    return done('Contrat enregistré.');
  }
  const [row] = await db.insert(contracts).values({ ...values, source: 'manual' }).returning({ id: contracts.id });
  await db.insert(contractHistory).values({ contractId: row!.id, source: 'staff', userId: g.user.id, changes: { created: { from: null, to: values.number ?? row!.id } } });
  refresh('/admin/espace-client/contrats');
  return done('Contrat créé.', row!.id);
}

export async function deleteContract(id: string): Promise<ActionResult> {
  const g = await guard('ec:contracts');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Contrat inconnu.');
  const [{ n }] = await db.select({ n: count() }).from(claims).where(eq(claims.contractId, id));
  if (n > 0) return fail('Ce contrat est lié à des déclarations : il ne peut pas être supprimé.');
  const [c] = await db.select().from(contracts).where(eq(contracts.id, id));
  if (!c) return fail('Contrat inconnu.');
  if (c.source !== 'manual') return fail('Seuls les contrats saisis manuellement peuvent être supprimés.');
  await db.delete(contracts).where(eq(contracts.id, id));
  await ecLog('info', 'contrat', `Contrat supprimé : ${c.number ?? c.id}`, { data: { by: g.user.email } });
  refresh('/admin/espace-client/contrats');
  return done('Contrat supprimé.');
}

/* ───────────── Documents ───────────── */

const STAFF_KINDS = ['contract_document', 'attestation', 'claim_document', 'other'] as const;

export async function uploadDocument(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:contracts');
  if ('error' in g) return g.error;
  const file = fd.get('file');
  if (!(file instanceof File) || !file.size) return fail('Choisissez un fichier.');
  const kind = str(fd, 'kind') as (typeof STAFF_KINDS)[number];
  if (!STAFF_KINDS.includes(kind)) return fail('Type de document invalide.');
  const refs = ['clientId', 'companyId', 'contractId', 'claimId'].map((k) => opt(fd, k));
  if (refs.some((x) => x && !isUuid(x)) || refs.every((x) => !x)) return fail('Rattachement invalide.');
  let [clientId, companyId, contractId] = refs as (string | null)[];
  const claimId = refs[3] ?? null;
  if (contractId) {
    const [c] = await db.select().from(contracts).where(eq(contracts.id, contractId));
    if (!c) return fail('Contrat inconnu.');
    companyId ??= c.companyId;
    clientId ??= c.clientId;
  }
  if (claimId) {
    const [c] = await db.select().from(claims).where(eq(claims.id, claimId));
    if (!c) return fail('Sinistre inconnu.');
    clientId ??= c.clientId;
    companyId ??= c.companyId;
    contractId ??= c.contractId;
  }
  const buf = Buffer.from(await file.arrayBuffer());
  // Le cabinet peut déposer tout format reconnu, dans la limite de la plateforme.
  const check = checkUpload(buf, file.name, { allowedTypes: [...FILE_MIMES], maxBytes: PLATFORM_MAX_UPLOAD_MB * 1024 * 1024 });
  if (!check.ok) return fail(check.error);
  await storeFile(
    {
      kind,
      clientId: clientId ?? null,
      companyId: companyId ?? null,
      contractId: contractId ?? null,
      claimId,
      title: opt(fd, 'title'),
      filename: check.filename,
      contentType: check.mime,
      uploadedBy: 'staff',
      uploadedByUserId: g.user.id,
      visibleToClient: bool(fd, 'visibleToClient'),
      validFrom: dateOrNull(str(fd, 'validFrom')),
      validUntil: dateOrNull(str(fd, 'validUntil')),
    },
    buf,
  );
  refresh();
  if (contractId) refresh(`/admin/espace-client/contrats/${contractId}`);
  if (claimId) refresh(`/admin/espace-client/sinistres/${claimId}`);
  if (clientId) refresh(`/admin/espace-client/clients/${clientId}`);
  return done('Document ajouté.');
}

export async function setFileVisibility(id: string, visible: boolean): Promise<ActionResult> {
  const g = await guard('ec:contracts');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Fichier inconnu.');
  await db.update(clientFiles).set({ visibleToClient: Boolean(visible) }).where(eq(clientFiles.id, id));
  refresh();
  return done(visible ? 'Document visible par le client.' : 'Document masqué au client.');
}

export async function archiveFile(id: string): Promise<ActionResult> {
  const g = await guard('ec:contracts');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Fichier inconnu.');
  const [f] = await db.select().from(clientFiles).where(eq(clientFiles.id, id));
  if (!f) return fail('Fichier inconnu.');
  if (f.uploadedBy !== 'staff') return fail('Seuls les documents déposés par le cabinet peuvent être retirés.');
  await db.update(clientFiles).set({ deletedAt: new Date(), visibleToClient: false }).where(eq(clientFiles.id, id));
  await ecLog('info', 'document', `Document retiré : ${f.filename}`, { data: { fileId: id, by: g.user.email } });
  refresh();
  return done('Document retiré.');
}
