import 'server-only';
/**
 * Données métier accessibles au chatbot : uniquement celles du client connecté, lues avec les
 * fonctions existantes de l'espace client (périmètre : ses contrats, ses entreprises, ses dossiers).
 * Aucune requête n'est construite à partir d'un texte saisi ou d'une réponse administrée.
 */
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { clientAccounts, insuredCompanies, clientCompanyLinks, users, chatAgents } from '@/lib/db/schema';
import { clientContracts, contractLabel } from '@/lib/espace-client/claims';
import { clientClaims, clientDocuments } from '@/lib/espace-client/queries';
import { TRANSMISSION_STATE_LABELS } from '@/lib/espace-client/config';
import { getSettings } from '@/lib/content/queries';
import { siteBaseUrl } from '@/lib/espace-client/server';
import type { Choice } from './scenario';

const frDate = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');

export interface ClientContext {
  clientId: string;
  values: Record<string, string>;
  contracts: Choice[];
  claims: Choice[];
  /** Fournisseurs et types de contrat du client (contextualisation des connaissances). */
  partnerIds: string[];
  contractTypes: string[];
  referentId: string | null;
  names: string[];
  contractRows: Awaited<ReturnType<typeof clientContracts>>;
}

/** Variables publiques (coordonnées du cabinet, liens), disponibles sur tous les canaux. */
export async function publicValues(): Promise<Record<string, string>> {
  const s = await getSettings();
  const base = siteBaseUrl();
  return {
    'cabinet.nom': s.site.name || '',
    'cabinet.telephone': s.contact.phone || '',
    'cabinet.email': s.contact.email || '',
    'lien.espaceClient': `${base}/espace-client`,
    'lien.declarerSinistre': `${base}/espace-client/sinistres/nouveau`,
    'lien.devis': `${base}/devis`,
  };
}

export async function clientContext(clientId: string, selectedContractId?: string | null): Promise<ClientContext> {
  const [acc] = await db
    .select({ firstName: clientAccounts.firstName, lastName: clientAccounts.lastName, email: clientAccounts.email, referentId: clientAccounts.referentUserId })
    .from(clientAccounts)
    .where(eq(clientAccounts.id, clientId));
  const companies = await db
    .select({ name: insuredCompanies.name, siren: insuredCompanies.siren })
    .from(clientCompanyLinks)
    .innerJoin(insuredCompanies, eq(insuredCompanies.id, clientCompanyLinks.companyId))
    .where(eq(clientCompanyLinks.clientId, clientId));
  const contractRows = await clientContracts(clientId);
  const claimRows = await clientClaims(clientId);
  const attestations = await clientDocuments(clientId, ['attestation']);
  let referentName = '';
  if (acc?.referentId) {
    const [r] = await db.select({ name: users.name, display: chatAgents.displayName }).from(users).leftJoin(chatAgents, eq(chatAgents.userId, users.id)).where(eq(users.id, acc.referentId));
    referentName = r?.display || r?.name || '';
  }
  const selected = contractRows.find((c) => c.contract.id === selectedContractId) ?? (contractRows.length === 1 ? contractRows[0] : undefined);
  const openClaims = claimRows.filter(({ claim }) => !claim.closedAt && claim.declarationState === 'validated');
  const latest = claimRows[0];
  const claimStatus = (c: (typeof claimRows)[number]) =>
    c.clientStatus ??
    c.claim.partnerStatusLabel ??
    (c.claim.closedAt ? 'Clôturé' : c.claim.declarationState === 'draft' ? 'Brouillon (non transmis)' : (TRANSMISSION_STATE_LABELS as Record<string, string>)[c.claim.transmissionState] ?? 'En cours de traitement');
  const base = siteBaseUrl();

  const values: Record<string, string> = {
    ...(await publicValues()),
    'client.prenom': acc?.firstName ?? '',
    'client.nom': acc?.lastName ?? '',
    'client.email': acc?.email ?? '',
    'entreprise.raisonSociale': companies[0]?.name ?? '',
    'entreprise.siren': companies[0]?.siren ?? '',
    'contrats.nombre': String(contractRows.length),
    'contrats.liste': contractRows.length
      ? contractRows.map(({ contract: c, productName }) => `• ${contractLabel(c, productName)}${c.expiryDate ? ` — échéance le ${frDate(c.expiryDate)}` : ''}`).join('\n')
      : 'Aucun contrat n’est encore rattaché à votre espace.',
    'contrat.numero': selected?.contract.number ?? '',
    'contrat.assureur': selected?.contract.insurerName ?? selected?.partnerName ?? '',
    'contrat.produit': selected?.productName ?? selected?.contract.productLabel ?? '',
    'contrat.dateEffet': frDate(selected?.contract.effectiveDate),
    'contrat.dateEcheance': frDate(selected?.contract.expiryDate),
    'contrat.garanties': selected?.contract.guarantees.length
      ? selected.contract.guarantees.map((g) => `• ${g.label}${g.ceiling ? ` — plafond : ${g.ceiling}` : ''}${g.deductible ? ` — franchise : ${g.deductible}` : ''}`).join('\n')
      : 'Les garanties de ce contrat ne sont pas renseignées dans votre espace : un conseiller peut vous les préciser.',
    'sinistres.nombreEnCours': String(openClaims.length),
    'sinistres.liste': claimRows.length ? claimRows.slice(0, 10).map((c) => `• ${c.claim.reference} — ${claimStatus(c)}`).join('\n') : 'Aucun dossier de sinistre.',
    'sinistre.reference': latest?.claim.reference ?? '',
    'sinistre.statut': latest ? claimStatus(latest) : '',
    'attestations.liste': attestations.length
      ? attestations.slice(0, 10).map((f) => `• ${f.title || f.filename}${f.validUntil ? ` (valable jusqu’au ${frDate(f.validUntil)})` : ''}`).join('\n') + `\nTéléchargement : ${base}/espace-client/attestations`
      : 'Aucune attestation n’est encore disponible dans votre espace.',
    'conseiller.nom': referentName || 'le cabinet',
  };
  return {
    clientId,
    values,
    contracts: contractRows.map(({ contract: c, productName, companyName }) => ({ value: c.id, label: `${contractLabel(c, productName)}${companyName ? ` (${companyName})` : ''}` })),
    claims: claimRows.filter(({ claim }) => claim.declarationState !== 'draft').map((c) => ({ value: c.claim.id, label: `${c.claim.reference} — ${claimStatus(c)}` })),
    partnerIds: [...new Set(contractRows.map((c) => c.contract.partnerId).filter((x): x is string => Boolean(x)))],
    contractTypes: [...new Set(contractRows.map((c) => (c.contract.contractType ?? '').toLowerCase()).filter(Boolean))],
    referentId: acc?.referentId ?? null,
    names: [acc?.firstName, acc?.lastName, ...companies.map((c) => c.name)].filter((x): x is string => Boolean(x)),
    contractRows,
  };
}
