import Link from 'next/link';
import { notFound } from 'next/navigation';
import { desc, eq, inArray, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { claims, clientAccounts, clientCompanyLinks, clientFiles, contracts, insuredCompanies, leads, partnerExternalRefs, partners } from '@/lib/db/schema';
import { hasEc, requireEc } from '@/lib/espace-client/server';
import { DECLARATION_STATE_LABELS } from '@/lib/espace-client/config';
import { accountStateLabel, EMAIL_STATUS_LABELS } from '@/lib/espace-client/activation';
import { resendInvitationAction, resetAccessAction } from '@/lib/espace-client/actions/admin-onboarding';
import { addExternalRef, linkCompany, removeExternalRef, sendActivationLink, setClientStatus, syncContractsNow, unlinkCompany, updateClientAccount } from '@/lib/espace-client/actions/admin-clients';
import { ActionForm } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Badge, Card, PageHeader, Table, td } from '@/components/admin/ui';
import { dateFr, DocumentUploadForm, FilesTable, TransmissionBadge } from '@/components/admin/espace-client/parts';
import { ReferentCard } from '@/components/admin/assistance/ReferentCard';

export default async function ClientPage({ params }: PageProps<'/admin/espace-client/clients/[id]'>) {
  const user = await requireEc('ec:read');
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [c] = await db.select().from(clientAccounts).where(eq(clientAccounts.id, id));
  if (!c) notFound();
  const links = await db
    .select({ companyId: insuredCompanies.id, name: insuredCompanies.name, siren: insuredCompanies.siren, role: clientCompanyLinks.role })
    .from(clientCompanyLinks)
    .innerJoin(insuredCompanies, eq(insuredCompanies.id, clientCompanyLinks.companyId))
    .where(eq(clientCompanyLinks.clientId, id));
  const companyIds = links.map((l) => l.companyId);
  const [allCompanies, contractRows, claimRows, refs, files, partnerList, lead, canClients, canContracts] = await Promise.all([
    db.select({ id: insuredCompanies.id, name: insuredCompanies.name }).from(insuredCompanies).orderBy(insuredCompanies.name).limit(1000),
    db
      .select({ id: contracts.id, number: contracts.number, productLabel: contracts.productLabel, insurerName: contracts.insurerName, status: contracts.status, expiryDate: contracts.expiryDate, partner: partners.name })
      .from(contracts)
      .leftJoin(partners, eq(partners.id, contracts.partnerId))
      .where(companyIds.length ? or(eq(contracts.clientId, id), inArray(contracts.companyId, companyIds)) : eq(contracts.clientId, id)),
    db.select().from(claims).where(eq(claims.clientId, id)).orderBy(desc(claims.createdAt)),
    db
      .select({ id: partnerExternalRefs.id, externalId: partnerExternalRefs.externalId, partner: partners.name, companyId: partnerExternalRefs.companyId })
      .from(partnerExternalRefs)
      .innerJoin(partners, eq(partners.id, partnerExternalRefs.partnerId))
      .where(companyIds.length ? or(eq(partnerExternalRefs.clientId, id), inArray(partnerExternalRefs.companyId, companyIds)) : eq(partnerExternalRefs.clientId, id)),
    db.select().from(clientFiles).where(eq(clientFiles.clientId, id)).orderBy(desc(clientFiles.createdAt)).limit(200),
    db.select({ id: partners.id, name: partners.name }).from(partners).orderBy(partners.name),
    c.leadId ? db.select({ id: leads.id, reference: leads.reference }).from(leads).where(eq(leads.id, c.leadId)).then((r) => r[0] ?? null) : null,
    hasEc(user, 'ec:clients'),
    hasEc(user, 'ec:contracts'),
  ]);
  const st = accountStateLabel(c);
  const welcome = EMAIL_STATUS_LABELS[c.welcomeEmailStatus] ?? { label: c.welcomeEmailStatus, tone: '' };
  const providers = [...new Set(contractRows.flatMap((k) => [k.insurerName, k.partner]).filter((x): x is string => Boolean(x)))];
  const name = [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email;
  return (
    <>
      <PageHeader
        title={name}
        back={{ href: '/admin/espace-client/clients', label: 'Clients' }}
        description={
          <>
            {c.email} · <Badge tone={st.tone}>{st.label}</Badge>
            {c.emailVerifiedAt ? ' · e-mail vérifié' : ''} · dernière connexion : {dateFr(c.lastLoginAt)}
          </>
        }
        actions={
          canClients && (
            <>
              {c.status === 'pending' && <RunButton action={sendActivationLink.bind(null, c.id)}>Envoyer / générer le lien d’activation</RunButton>}
              {c.status === 'active' && <RunButton action={setClientStatus.bind(null, c.id, 'suspended', '')} className="btn-secondary btn-sm text-err">Suspendre le compte</RunButton>}
              {c.status === 'suspended' && <RunButton action={setClientStatus.bind(null, c.id, 'active', '')}>Réactiver le compte</RunButton>}
            </>
          )
        }
      />
      {c.status === 'suspended' && c.suspendedReason && <p className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-err">Motif de suspension : {c.suspendedReason}</p>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Accès à l’espace client" className="lg:col-span-2">
          <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div><dt className="inline text-muted">Statut du compte : </dt><dd className="inline"><Badge tone={st.tone}>{st.label}</Badge></dd></div>
            <div><dt className="inline text-muted">Compte créé le : </dt><dd className="inline">{dateFr(c.createdAt)}</dd></div>
            <div>
              <dt className="inline text-muted">E-mail de bienvenue : </dt>
              <dd className="inline"><Badge tone={welcome.tone}>{welcome.label}</Badge>{c.welcomeEmailSentAt ? ` le ${dateFr(c.welcomeEmailSentAt)}` : ''}</dd>
            </div>
            <div>
              <dt className="inline text-muted">Changement du mot de passe : </dt>
              <dd className="inline">{c.mustChangePassword ? `obligatoire, non effectué${c.tempPasswordExpiresAt ? ` (mot de passe temporaire valable jusqu’au ${dateFr(c.tempPasswordExpiresAt)})` : ''}` : c.passwordChangedAt ? `effectué le ${dateFr(c.passwordChangedAt)}` : c.passwordHash ? 'mot de passe choisi par le client' : 'aucun mot de passe'}</dd>
            </div>
            <div><dt className="inline text-muted">Première connexion : </dt><dd className="inline">{dateFr(c.firstLoginAt)}</dd></div>
            <div><dt className="inline text-muted">Dernière connexion : </dt><dd className="inline">{dateFr(c.lastLoginAt)}</dd></div>
            <div><dt className="inline text-muted">Contrats associés : </dt><dd className="inline">{contractRows.length ? contractRows.map((k) => k.number ?? 'sans numéro').join(', ') : 'aucun'}</dd></div>
            <div><dt className="inline text-muted">Fournisseurs d’assurance : </dt><dd className="inline">{providers.length ? providers.join(', ') : '—'}</dd></div>
          </dl>
          {c.welcomeEmailError && c.welcomeEmailStatus !== 'sent' && <p className="mt-2 text-xs text-err">{c.welcomeEmailError}</p>}
          {canClients && c.status === 'active' && (
            <div className="mt-3 flex flex-wrap gap-2">
              {c.mustChangePassword && <RunButton action={resendInvitationAction.bind(null, c.id)}>Renvoyer une invitation sécurisée</RunButton>}
              <RunButton action={resetAccessAction.bind(null, c.id)}>Réinitialiser l’accès</RunButton>
            </div>
          )}
          <p className="mt-2 text-xs text-muted">Le mot de passe du client n’est jamais visible : seuls des mots de passe temporaires, envoyés directement par e-mail, peuvent être générés.</p>
        </Card>
        <Card title="Identité">
          {canClients ? (
            <ActionForm action={updateClientAccount}>
              <input type="hidden" name="id" value={c.id} />
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="field-label">Prénom</span>
                  <input name="firstName" defaultValue={c.firstName ?? ''} required className="field-input" />
                </label>
                <label className="block">
                  <span className="field-label">Nom</span>
                  <input name="lastName" defaultValue={c.lastName ?? ''} required className="field-input" />
                </label>
                <label className="block sm:col-span-2">
                  <span className="field-label">Téléphone</span>
                  <input name="phone" defaultValue={c.phone ?? ''} className="field-input" />
                </label>
                <label className="block sm:col-span-2">
                  <span className="field-label">Notes internes (non visibles du client)</span>
                  <textarea name="notes" rows={3} defaultValue={c.notes} className="field-input" />
                </label>
              </div>
            </ActionForm>
          ) : (
            <p className="text-sm">{c.phone ?? '—'}</p>
          )}
          {lead && (
            <p className="mt-3 text-sm">
              Rapproché de la demande{' '}
              <Link className="link" href={`/admin/demandes/${lead.id}`}>{lead.reference}</Link>
            </p>
          )}
        </Card>

        <ReferentCard user={user} clientId={c.id} referentUserId={c.referentUserId} />

        <Card title="Entreprises assurées">
          <ul className="mb-3 space-y-2 text-sm">
            {links.map((l) => (
              <li key={l.companyId} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <Link className="link font-bold" href={`/admin/espace-client/entreprises/${l.companyId}`}>{l.name}</Link>
                  {l.siren ? ` · ${l.siren}` : ''}
                  {l.role ? ` · ${l.role}` : ''}
                </span>
                {canClients && <RunButton action={unlinkCompany.bind(null, c.id, l.companyId)} className="text-sm text-err underline">Détacher</RunButton>}
              </li>
            ))}
            {!links.length && <li className="text-muted">Aucune entreprise rattachée.</li>}
          </ul>
          {canClients && (
            <ActionForm action={linkCompany} submitLabel="Rattacher" inlineSubmit className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="clientId" value={c.id} />
              <select name="companyId" required className="field-input max-w-xs" aria-label="Entreprise">
                <option value="">Choisir une entreprise…</option>
                {allCompanies.map((x) => (
                  <option key={x.id} value={x.id}>{x.name}</option>
                ))}
              </select>
              <input name="role" placeholder="Qualité" className="field-input max-w-[10rem]" aria-label="Qualité" />
            </ActionForm>
          )}
          <p className="mt-2 text-xs">
            <Link className="link" href="/admin/espace-client/entreprises">Créer une entreprise assurée</Link>
          </p>
        </Card>

        <Card title="Références chez les partenaires">
          <ul className="mb-3 space-y-2 text-sm">
            {refs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {r.partner} : <code>{r.externalId}</code>
                  {r.companyId ? ' (entreprise)' : ' (client)'}
                </span>
                {canContracts && (
                  <span className="flex gap-2">
                    <RunButton action={syncContractsNow.bind(null, r.id)} className="link text-sm">Synchroniser les contrats</RunButton>
                    <RunButton action={removeExternalRef.bind(null, r.id)} className="text-sm text-err underline">Retirer</RunButton>
                  </span>
                )}
              </li>
            ))}
            {!refs.length && <li className="text-muted">Aucune référence : les contrats ne peuvent pas être récupérés automatiquement.</li>}
          </ul>
          {canContracts && partnerList.length > 0 && (
            <ActionForm action={addExternalRef} submitLabel="Ajouter" inlineSubmit className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="clientId" value={c.id} />
              <select name="partnerId" required className="field-input max-w-[12rem]" aria-label="Partenaire">
                {partnerList.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <input name="externalId" required placeholder="Identifiant chez le partenaire" className="field-input max-w-xs" aria-label="Identifiant" />
            </ActionForm>
          )}
        </Card>

        <Card title="Contrats">
          <ul className="space-y-2 text-sm">
            {contractRows.map((k) => (
              <li key={k.id}>
                <Link className="link font-bold" href={`/admin/espace-client/contrats/${k.id}`}>{k.number ?? k.productLabel ?? 'Contrat'}</Link>
                {[k.insurerName, k.status, k.expiryDate ? `échéance ${dateFr(k.expiryDate, false)}` : null].filter(Boolean).map((x) => ` · ${x}`)}
              </li>
            ))}
            {!contractRows.length && <li className="text-muted">Aucun contrat.</li>}
          </ul>
          {canContracts && links.length > 0 && (
            <p className="mt-3 text-sm">
              <Link className="link" href={`/admin/espace-client/contrats?entreprise=${links[0]!.companyId}&client=${c.id}`}>Saisir un contrat</Link>
            </p>
          )}
        </Card>
      </div>

      <h2 className="mt-8 mb-3 text-lg font-extrabold">Sinistres</h2>
      <Table head={['Dossier', 'Déclaration', 'Transmission', 'Créé le']}>
        {claimRows.map((k) => (
          <tr key={k.id}>
            <td className={td}>
              <Link className="link font-bold" href={`/admin/espace-client/sinistres/${k.id}`}>{k.reference}</Link>
            </td>
            <td className={td}>{DECLARATION_STATE_LABELS[k.declarationState]}</td>
            <td className={td}>
              <TransmissionBadge state={k.transmissionState} />
            </td>
            <td className={td}>{dateFr(k.createdAt)}</td>
          </tr>
        ))}
        {!claimRows.length && (
          <tr>
            <td className={td} colSpan={4}>Aucune déclaration.</td>
          </tr>
        )}
      </Table>

      <h2 className="mt-8 mb-3 text-lg font-extrabold">Documents</h2>
      <FilesTable files={files} canEdit={canContracts} />
      {canContracts && (
        <Card title="Déposer un document" className="mt-4">
          <DocumentUploadForm clientId={c.id} companyId={links[0]?.companyId ?? null} />
        </Card>
      )}
    </>
  );
}
