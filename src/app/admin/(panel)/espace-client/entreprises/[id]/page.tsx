import Link from 'next/link';
import { notFound } from 'next/navigation';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { clientAccounts, clientCompanyLinks, clientFiles, contracts, insuredCompanies, leads, partnerExternalRefs, partners, veilleCompanies } from '@/lib/db/schema';
import { hasEc, requireEc } from '@/lib/espace-client/server';
import { addExternalRef, removeExternalRef, saveCompany, syncContractsNow } from '@/lib/espace-client/actions/admin-clients';
import { ActionForm } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Card, PageHeader } from '@/components/admin/ui';
import { dateFr, DocumentUploadForm, FilesTable } from '@/components/admin/espace-client/parts';

export default async function CompanyPage({ params }: PageProps<'/admin/espace-client/entreprises/[id]'>) {
  const user = await requireEc('ec:read');
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [c] = await db.select().from(insuredCompanies).where(eq(insuredCompanies.id, id));
  if (!c) notFound();
  const [members, contractRows, refs, files, partnerList, veille, leadMatches, canClients, canContracts] = await Promise.all([
    db
      .select({ id: clientAccounts.id, email: clientAccounts.email, firstName: clientAccounts.firstName, lastName: clientAccounts.lastName, role: clientCompanyLinks.role })
      .from(clientCompanyLinks)
      .innerJoin(clientAccounts, eq(clientAccounts.id, clientCompanyLinks.clientId))
      .where(eq(clientCompanyLinks.companyId, id)),
    db.select().from(contracts).where(eq(contracts.companyId, id)).orderBy(desc(contracts.createdAt)),
    db
      .select({ id: partnerExternalRefs.id, externalId: partnerExternalRefs.externalId, partner: partners.name })
      .from(partnerExternalRefs)
      .innerJoin(partners, eq(partners.id, partnerExternalRefs.partnerId))
      .where(eq(partnerExternalRefs.companyId, id)),
    db.select().from(clientFiles).where(eq(clientFiles.companyId, id)).orderBy(desc(clientFiles.createdAt)).limit(200),
    db.select({ id: partners.id, name: partners.name }).from(partners).orderBy(partners.name),
    c.veilleCompanyId ? db.select({ id: veilleCompanies.id, name: veilleCompanies.name }).from(veilleCompanies).where(eq(veilleCompanies.id, c.veilleCompanyId)).then((r) => r[0] ?? null) : null,
    // Demandes entrantes portant le même SIREN : affichées pour rapprochement, jamais fusionnées automatiquement.
    c.siren ? db.select({ id: leads.id, reference: leads.reference, createdAt: leads.createdAt }).from(leads).where(eq(leads.siren, c.siren)).orderBy(desc(leads.createdAt)).limit(10) : [],
    hasEc(user, 'ec:clients'),
    hasEc(user, 'ec:contracts'),
  ]);
  return (
    <>
      <PageHeader title={c.name} back={{ href: '/admin/espace-client/entreprises', label: 'Entreprises assurées' }} description={c.siren ? `SIREN ${c.siren}` : 'SIREN non renseigné'} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Informations">
          {canClients ? (
            <ActionForm action={saveCompany}>
              <input type="hidden" name="id" value={c.id} />
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className="field-label">Raison sociale</span>
                  <input name="name" required defaultValue={c.name} className="field-input" />
                </label>
                <label className="block">
                  <span className="field-label">SIREN</span>
                  <input name="siren" defaultValue={c.siren ?? ''} className="field-input" />
                </label>
                <label className="block">
                  <span className="field-label">SIRET</span>
                  <input name="siret" defaultValue={c.siret ?? ''} className="field-input" />
                </label>
                <label className="block sm:col-span-2">
                  <span className="field-label">Adresse</span>
                  <input name="address" defaultValue={c.address ?? ''} className="field-input" />
                </label>
                <label className="block">
                  <span className="field-label">Code postal</span>
                  <input name="postalCode" defaultValue={c.postalCode ?? ''} className="field-input" />
                </label>
                <label className="block">
                  <span className="field-label">Ville</span>
                  <input name="city" defaultValue={c.city ?? ''} className="field-input" />
                </label>
                <label className="block sm:col-span-2">
                  <span className="field-label">Représentant</span>
                  <input name="representative" defaultValue={c.representative ?? ''} className="field-input" />
                </label>
                <label className="block sm:col-span-2">
                  <span className="field-label">Notes internes</span>
                  <textarea name="notes" rows={3} defaultValue={c.notes} className="field-input" />
                </label>
              </div>
            </ActionForm>
          ) : (
            <p className="text-sm">{[c.address, c.postalCode, c.city].filter(Boolean).join(', ') || '—'}</p>
          )}
        </Card>
        <div className="space-y-6">
          <Card title="Rapprochements">
            <p className="text-sm">
              Veille :{' '}
              {veille ? (
                <Link className="link" href={`/admin/veille/entreprises/${veille.id}`}>{veille.name ?? 'fiche veille'}</Link>
              ) : (
                'aucune fiche de veille avec ce SIREN'
              )}
            </p>
            <div className="mt-2 text-sm">
              Demandes entrantes (même SIREN) :
              <ul className="mt-1 list-disc pl-5">
                {leadMatches.map((l) => (
                  <li key={l.id}>
                    <Link className="link" href={`/admin/demandes/${l.id}`}>{l.reference}</Link> · {dateFr(l.createdAt)}
                    {canClients && (
                      <>
                        {' · '}
                        <Link className="link" href={`/admin/espace-client/clients?lead=${l.id}`}>créer un compte client</Link>
                      </>
                    )}
                  </li>
                ))}
                {!leadMatches.length && <li className="text-muted">aucune</li>}
              </ul>
            </div>
          </Card>
          <Card title="Utilisateurs de l’espace client">
            <ul className="space-y-1 text-sm">
              {members.map((m) => (
                <li key={m.id}>
                  <Link className="link" href={`/admin/espace-client/clients/${m.id}`}>{[m.firstName, m.lastName].filter(Boolean).join(' ') || m.email}</Link>
                  {m.role ? ` · ${m.role}` : ''}
                </li>
              ))}
              {!members.length && <li className="text-muted">Aucun compte rattaché.</li>}
            </ul>
          </Card>
          <Card title="Références chez les partenaires">
            <ul className="mb-3 space-y-2 text-sm">
              {refs.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {r.partner} : <code>{r.externalId}</code>
                  </span>
                  {canContracts && (
                    <span className="flex gap-2">
                      <RunButton action={syncContractsNow.bind(null, r.id)} className="link text-sm">Synchroniser les contrats</RunButton>
                      <RunButton action={removeExternalRef.bind(null, r.id)} className="text-sm text-err underline">Retirer</RunButton>
                    </span>
                  )}
                </li>
              ))}
              {!refs.length && <li className="text-muted">Aucune référence.</li>}
            </ul>
            {canContracts && partnerList.length > 0 && (
              <ActionForm action={addExternalRef} submitLabel="Ajouter" inlineSubmit className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="companyId" value={c.id} />
                <select name="partnerId" required className="field-input max-w-[12rem]" aria-label="Partenaire">
                  {partnerList.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
                <input name="externalId" required placeholder="Identifiant chez le partenaire" className="field-input max-w-xs" aria-label="Identifiant" />
              </ActionForm>
            )}
          </Card>
        </div>
      </div>
      <Card
        title="Contrats"
        className="mt-6"
        actions={canContracts && <Link className="btn-secondary btn-sm" href={`/admin/espace-client/contrats?entreprise=${c.id}`}>Saisir un contrat</Link>}
      >
        <ul className="space-y-1 text-sm">
          {contractRows.map((k) => (
            <li key={k.id}>
              <Link className="link font-bold" href={`/admin/espace-client/contrats/${k.id}`}>{k.number ?? k.productLabel ?? 'Contrat'}</Link>
              {[k.insurerName, k.status].filter(Boolean).map((x) => ` · ${x}`)}
            </li>
          ))}
          {!contractRows.length && <li className="text-muted">Aucun contrat.</li>}
        </ul>
      </Card>
      <h2 className="mt-8 mb-3 text-lg font-extrabold">Documents</h2>
      <FilesTable files={files} canEdit={canContracts} />
      {canContracts && (
        <Card title="Déposer un document" className="mt-4">
          <DocumentUploadForm companyId={c.id} />
        </Card>
      )}
    </>
  );
}
