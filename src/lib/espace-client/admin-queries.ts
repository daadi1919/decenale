import 'server-only';
/** Requêtes de lecture partagées par les pages du back-office de l'espace client. */
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { clientAccounts, insuredCompanies, partnerProducts, partners } from '@/lib/db/schema';

/** Options des listes déroulantes du formulaire de contrat. */
export async function contractOptions() {
  const [companies, clients, partnerRows, products] = await Promise.all([
    db.select({ id: insuredCompanies.id, label: insuredCompanies.name }).from(insuredCompanies).orderBy(insuredCompanies.name).limit(2000),
    db
      .select({ id: clientAccounts.id, email: clientAccounts.email, firstName: clientAccounts.firstName, lastName: clientAccounts.lastName })
      .from(clientAccounts)
      .orderBy(clientAccounts.email)
      .limit(2000),
    db.select({ id: partners.id, label: partners.name }).from(partners).orderBy(partners.name),
    db
      .select({ id: partnerProducts.id, name: partnerProducts.name, partner: partners.name })
      .from(partnerProducts)
      .innerJoin(partners, eq(partners.id, partnerProducts.partnerId))
      .orderBy(partners.name, partnerProducts.name),
  ]);
  return {
    companies,
    clients: clients.map((c) => ({ id: c.id, label: `${[c.firstName, c.lastName].filter(Boolean).join(' ')} <${c.email}>`.trim() })),
    partners: partnerRows,
    products: products.map((p) => ({ id: p.id, label: `${p.partner} — ${p.name}` })),
  };
}
