/**
 * Transfert d'une opportunité vers le système de demandes existant.
 * - Prospect sortant : type « prospect », origine « outbound », sans consentement ni
 *   formulaire (aucun champ de demande de devis n'est inventé), aucune notification.
 * - Si une demande non anonymisée existe déjà pour le même SIREN, l'opportunité y est
 *   rattachée (pas de doublon) avec une trace dans son historique.
 * - Entreprise opposée à la prospection : transfert refusé.
 */
import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import {
  leadEvents,
  leads,
  veilleCampaigns,
  veilleCompanies,
  veilleContacts,
  veilleEvents,
  veilleMandates,
  veilleOpportunities,
  veillePeople,
} from '@/lib/db/schema';
import { makeReference } from '@/lib/leads/reference';
import { formatPhoneFr } from '../normalize';
import { eventLabel } from '../types';
import type { Ctx } from './context';

export type TransferResult = { status: 'transferred' | 'linked_existing'; leadId: string } | { status: 'refused' | 'already'; reason: string };

export async function transferOpportunity(ctx: Ctx, opportunityId: string, userId: string | null): Promise<TransferResult> {
  const { db } = ctx;
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ o: veilleOpportunities, c: veilleCompanies, e: veilleEvents, camp: veilleCampaigns })
      .from(veilleOpportunities)
      .innerJoin(veilleCompanies, eq(veilleCompanies.id, veilleOpportunities.companyId))
      .leftJoin(veilleEvents, eq(veilleEvents.id, veilleOpportunities.eventId))
      .leftJoin(veilleCampaigns, eq(veilleCampaigns.id, veilleOpportunities.campaignId))
      .where(eq(veilleOpportunities.id, opportunityId))
      .for('update', { of: veilleOpportunities });
    if (!row) return { status: 'refused', reason: 'Opportunité introuvable' };
    const { o, c, e, camp } = row;
    if (o.transferStatus !== 'not_transferred') return { status: 'already', reason: 'Déjà transmise' };
    if (c.prospectingOptOut) return { status: 'refused', reason: `Entreprise opposée à la prospection : ${c.optOutReason ?? ''}` };
    const now = ctx.now();
    const evText = e ? `${eventLabel(e.type)}${e.effectiveDate ? ` du ${e.effectiveDate}` : ''}` : 'sans événement déclencheur';

    const [existing] = await tx
      .select({ id: leads.id, reference: leads.reference })
      .from(leads)
      .where(and(eq(leads.siren, c.siren), isNull(leads.anonymizedAt)))
      .orderBy(desc(leads.createdAt))
      .limit(1);
    if (existing) {
      await tx.insert(leadEvents).values({ leadId: existing.id, type: 'veille_transfer', note: `Opportunité de veille ${o.reference} rattachée (${evText}).`, userId });
      await tx.update(leads).set({ lastActivityAt: now }).where(eq(leads.id, existing.id));
      await tx
        .update(veilleOpportunities)
        .set({ transferStatus: 'linked_existing', leadId: existing.id, transferredAt: now, transferredById: userId, updatedAt: now })
        .where(eq(veilleOpportunities.id, o.id));
      return { status: 'linked_existing', leadId: existing.id };
    }

    // Coordonnées professionnelles de l'entreprise : la plus fiable de chaque type, jamais une valeur inventée.
    const contacts = await tx
      .select()
      .from(veilleContacts)
      .where(and(eq(veilleContacts.companyId, c.id), inArray(veilleContacts.kind, ['phone', 'email', 'website']), ne(veilleContacts.verificationStatus, 'invalid')))
      .orderBy(desc(veilleContacts.manual), desc(veilleContacts.confidence));
    const best = (k: string) => contacts.find((x) => x.kind === k) ?? null;
    const phone = best('phone');
    const email = best('email');
    const website = best('website');

    // Identité d'un dirigeant : uniquement si l'utilisateur l'a autorisé (licence INPI, RGPD).
    let firstName: string | null = null;
    let lastName: string | null = null;
    if (ctx.settings.compliance.officersInTransfers) {
      const [officer] = await tx
        .select({ lastName: veillePeople.lastName, firstNames: veillePeople.firstNames })
        .from(veilleMandates)
        .innerJoin(veillePeople, eq(veillePeople.id, veilleMandates.personId))
        .where(and(eq(veilleMandates.companyId, c.id), eq(veilleMandates.status, 'current'), eq(veillePeople.kind, 'person'), eq(veillePeople.prospectingOptOut, false)))
        .limit(1);
      firstName = officer?.firstNames?.split(' ')[0] ?? null;
      lastName = officer?.lastName ?? null;
    }

    const [lead] = await tx
      .insert(leads)
      .values({
        reference: makeReference(now),
        type: 'prospect',
        origin: 'outbound',
        status: 'new',
        formKey: null,
        consentText: null,
        consentAt: null,
        companyName: c.name ?? c.commercialName,
        siren: c.siren,
        siret: c.headSiret,
        firstName,
        lastName,
        email: email?.normalizedValue ?? null,
        phone: phone ? formatPhoneFr(phone.normalizedValue) : null,
        postalCode: c.postalCode,
        data: {
          veille: {
            opportunite: o.reference,
            opportuniteId: o.id,
            entrepriseId: c.id,
            campagne: camp?.name ?? null,
            evenement: e ? { type: e.type, libelle: eventLabel(e.type), date: e.effectiveDate ?? e.publicationDate, source: e.sourceKey, url: e.sourceUrl } : null,
            score: o.score,
            naf: c.nafCode,
            activite: c.nafLabel ?? c.mainActivity,
            formeJuridique: c.legalFormCode,
            dateCreation: c.creationDate,
            adresse: [c.address, c.postalCode, c.city].filter(Boolean).join(' '),
            siteInternet: website?.normalizedValue ?? null,
            sources: c.sources,
            coordonnees: [phone, email, website].filter(Boolean).map((x) => ({ type: x!.kind, valeur: x!.value, source: x!.sourceKey, url: x!.sourceUrl, confiance: x!.confidence })),
            mention: 'Prospect détecté par la veille : cette entreprise n’a pas demandé de devis.',
          },
        },
        source: { canal: 'veille', campagne: camp?.name ?? '', evenement: e?.type ?? '' },
        lastActivityAt: now,
      })
      .returning({ id: leads.id });
    await tx.insert(leadEvents).values({ leadId: lead!.id, type: 'veille_transfer', note: `Prospect sortant créé depuis l’opportunité ${o.reference} (${evText}). Aucune demande de devis.`, userId });
    await tx
      .update(veilleOpportunities)
      .set({ transferStatus: 'transferred', leadId: lead!.id, transferredAt: now, transferredById: userId, updatedAt: now })
      .where(eq(veilleOpportunities.id, o.id));
    return { status: 'transferred', leadId: lead!.id };
  });
}
