import Link from 'next/link';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { clientAccounts, clientOnboardings, contracts, partners, type Lead } from '@/lib/db/schema';
import { EMAIL_STATUS_LABELS, FINALIZATION_CHECKS } from '@/lib/espace-client/activation';
import { confirmIdentityAction, finalizeLeadAction, rejectIdentityAction, retryOnboardingEmailAction } from '@/lib/espace-client/actions/admin-onboarding';
import { ActionForm } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Badge, Card } from '@/components/admin/ui';
import { dateFr } from './parts';

/**
 * Fiche demande : passage définitif à « Gagné » (conditions attestées, références du contrat)
 * qui crée ou retrouve le client, son accès et le contrat ; puis suivi de cette finalisation.
 */
export async function LeadFinalization({ lead, canFinalize, canManageClients }: { lead: Lead; canFinalize: boolean; canManageClients: boolean }) {
  const [ob] = await db
    .select({ ob: clientOnboardings, email: clientAccounts.email, number: contracts.number, insurer: contracts.insurerName })
    .from(clientOnboardings)
    .leftJoin(clientAccounts, eq(clientAccounts.id, clientOnboardings.clientId))
    .leftJoin(contracts, eq(contracts.id, clientOnboardings.contractId))
    .where(eq(clientOnboardings.leadId, lead.id));

  if (ob) {
    const o = ob.ob;
    const mail = EMAIL_STATUS_LABELS[o.emailStatus] ?? { label: o.emailStatus, tone: '' };
    return (
      <Card title="Contrat finalisé">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted">Contrat</dt>
          <dd>
            {o.contractId ? (
              <Link className="link" href={`/admin/espace-client/contrats/${o.contractId}`}>
                n° {ob.number}
              </Link>
            ) : (
              '—'
            )}
            {ob.insurer ? ` · ${ob.insurer}` : ''}
          </dd>
          <dt className="text-muted">Client</dt>
          <dd>
            {o.clientId && o.status !== 'identity_rejected' ? (
              <Link className="link" href={`/admin/espace-client/clients/${o.clientId}`}>
                {ob.email}
              </Link>
            ) : (
              'aucun compte rattaché'
            )}
            {o.mode === 'new_account' ? ' (compte créé)' : o.status === 'completed' ? ' (compte existant)' : ''}
          </dd>
          <dt className="text-muted">Finalisé le</dt>
          <dd>{dateFr(o.createdAt)}</dd>
          <dt className="text-muted">E-mail</dt>
          <dd>
            {o.status === 'identity_rejected' ? (
              'aucun envoi'
            ) : (
              <Badge tone={mail.tone}>
                {o.emailKind === 'welcome' ? 'Bienvenue' : 'Nouveau contrat'} : {mail.label}
              </Badge>
            )}
            {o.emailSentAt && <span className="ml-1 text-xs text-muted">le {dateFr(o.emailSentAt)}</span>}
          </dd>
        </dl>
        {o.emailError && o.emailStatus !== 'sent' && <p className="mt-2 text-xs text-err">{o.emailError}</p>}
        {o.status === 'identity_check' && (
          <div className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-semibold">Un compte existe déjà avec l’adresse {ob.email}.</p>
            <p className="mt-1">Le nom et l’entreprise ne concordent pas assez pour un rattachement automatique. Vérifiez l’identité du client avant de rattacher le contrat.</p>
            {canManageClients && (
              <div className="mt-2 flex flex-wrap gap-2">
                <RunButton action={confirmIdentityAction.bind(null, o.id, lead.id)} className="btn btn-sm">
                  Même client : rattacher
                </RunButton>
                <RunButton action={rejectIdentityAction.bind(null, o.id, lead.id)} className="btn-secondary btn-sm">
                  Client différent
                </RunButton>
              </div>
            )}
          </div>
        )}
        {canManageClients && o.status === 'completed' && o.emailStatus !== 'sent' && o.emailStatus !== 'sending' && (
          <div className="mt-3">
            <RunButton action={retryOnboardingEmailAction.bind(null, o.id, lead.id)}>
              {o.emailKind === 'welcome' ? 'Renvoyer l’invitation (nouveau mot de passe temporaire)' : 'Renvoyer l’e-mail'}
            </RunButton>
          </div>
        )}
      </Card>
    );
  }

  if (!canFinalize || lead.anonymizedAt) return null;
  const partnerList = await db.select({ id: partners.id, name: partners.name }).from(partners).orderBy(partners.name);
  const emailReady = Boolean(process.env.RESEND_API_KEY && process.env.NOTIFY_FROM_EMAIL);
  const input = 'field-input min-h-10 py-2 text-sm';
  return (
    <Card title="Finaliser le contrat (statut « Gagné »)">
      <p className="mb-3 text-xs text-muted">
        Le statut « Gagné » n’est appliqué que lorsque le dossier est réellement finalisé. Il crée alors (ou retrouve) le client, son accès à l’espace client et le contrat, puis envoie l’e-mail de bienvenue.
      </p>
      {!emailReady && (
        <p className="mb-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
          L’envoi d’e-mails n’est pas configuré : le compte sera créé et l’invitation pourra être envoyée depuis la fiche du client une fois l’envoi configuré.
        </p>
      )}
      <ActionForm action={finalizeLeadAction.bind(null, lead.id)} submitLabel="Finaliser et passer en « Gagné »" inlineSubmit submitClassName="btn btn-sm mt-3 w-full">
        <fieldset className="grid gap-1 text-sm">
          <legend className="mb-1 font-semibold">Conditions (toutes requises)</legend>
          {FINALIZATION_CHECKS.map((c) => (
            <label key={c.key} className="flex items-start gap-2">
              <input type="checkbox" name={`check_${c.key}`} className="mt-1" /> {c.label}
            </label>
          ))}
        </fieldset>
        <fieldset className="mt-3 grid gap-2 text-sm">
          <legend className="mb-1 font-semibold">Références définitives du contrat</legend>
          <input name="contractNumber" required placeholder="Numéro de contrat" aria-label="Numéro de contrat" className={input} />
          <input name="insurerName" required placeholder="Assureur ou fournisseur" aria-label="Assureur ou fournisseur" className={input} />
          <select name="partnerId" defaultValue="" aria-label="Partenaire (grossiste)" className={input}>
            <option value="">Partenaire / grossiste (facultatif)</option>
            {partnerList.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input name="productLabel" placeholder="Produit (facultatif)" aria-label="Produit" defaultValue={lead.productInterest ?? ''} className={input} />
          <input name="contractType" placeholder="Type de contrat (facultatif)" aria-label="Type de contrat" className={input} />
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-muted">
              Date d’effet
              <input name="effectiveDate" type="date" required className={input} />
            </label>
            <label className="text-xs text-muted">
              Échéance
              <input name="expiryDate" type="date" className={input} />
            </label>
          </div>
        </fieldset>
        <fieldset className="mt-3 grid gap-2 text-sm">
          <legend className="mb-1 font-semibold">Client et entreprise</legend>
          <input name="clientEmail" type="email" required defaultValue={lead.email ?? ''} placeholder="E-mail (identifiant)" aria-label="E-mail du client" className={input} />
          <div className="grid grid-cols-2 gap-2">
            <input name="clientFirstName" required defaultValue={lead.firstName ?? ''} placeholder="Prénom" aria-label="Prénom" className={input} />
            <input name="clientLastName" required defaultValue={lead.lastName ?? ''} placeholder="Nom" aria-label="Nom" className={input} />
          </div>
          <input name="clientPhone" defaultValue={lead.phone ?? ''} placeholder="Téléphone" aria-label="Téléphone" className={input} />
          <input name="companyName" required defaultValue={lead.companyName ?? ''} placeholder="Raison sociale" aria-label="Raison sociale" className={input} />
          <input name="siren" defaultValue={lead.siren ?? ''} inputMode="numeric" placeholder="SIREN" aria-label="SIREN" className={input} />
        </fieldset>
        <fieldset className="mt-3 grid gap-2 text-sm">
          <legend className="mb-1 font-semibold">Documents destinés au client (facultatif)</legend>
          <label className="text-xs text-muted">
            Contrat signé
            <input name="contractFile" type="file" className="mt-1 block w-full text-xs" />
          </label>
          <label className="text-xs text-muted">
            Attestation d’assurance
            <input name="attestationFile" type="file" className="mt-1 block w-full text-xs" />
          </label>
        </fieldset>
      </ActionForm>
    </Card>
  );
}
