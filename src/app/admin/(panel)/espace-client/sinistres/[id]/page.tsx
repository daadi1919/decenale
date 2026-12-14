import Link from 'next/link';
import { notFound } from 'next/navigation';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import {
  claimClientStatuses,
  claimDocumentRequests,
  claimMessages,
  claims,
  claimStatusHistory,
  clientAccounts,
  clientFiles,
  contracts,
  insuredCompanies,
  partners,
  partnerTransmissions,
  users,
} from '@/lib/db/schema';
import { hasEc, requireEc } from '@/lib/espace-client/server';
import { DECLARATION_STATE_LABELS } from '@/lib/espace-client/config';
import { buildSummary } from '@/lib/espace-client/claims';
import { PARTNER_INFO_LABELS, supportsOp } from '@/lib/espace-client/processing';
import {
  cancelDocumentRequest,
  closeClaimAction,
  postStaffMessage,
  recordManualConfirmation,
  recordPartnerStatus,
  reopenClaim,
  requestDocument,
  setClaimClientStatus,
  setManualHandling,
  syncClaimNow,
  transmitClaimNow,
} from '@/lib/espace-client/actions/admin-claims';
import { ActionForm } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Badge, Card, PageHeader, Table, td } from '@/components/admin/ui';
import { dateFr, DocumentUploadForm, FilesTable, TransmissionBadge } from '@/components/admin/espace-client/parts';

const AUTHOR_LABELS: Record<string, string> = { client: 'Client', staff: 'Cabinet', partner: 'Partenaire', system: 'Système' };
const KIND_LABELS: Record<string, string> = { declaration: 'Déclaration', transmission: 'Transmission', partner: 'Statut partenaire', client: 'Statut client' };
const REQUEST_LABELS: Record<string, string> = { open: 'En attente', received: 'Reçu', transmitted: 'Transmis', cancelled: 'Annulée' };
const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v, null, 2));

export default async function AdminClaimPage({ params }: PageProps<'/admin/espace-client/sinistres/[id]'>) {
  const user = await requireEc('ec:read');
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [row] = await db
    .select({ c: claims, client: clientAccounts, company: insuredCompanies.name, contract: contracts, partner: partners })
    .from(claims)
    .innerJoin(clientAccounts, eq(clientAccounts.id, claims.clientId))
    .leftJoin(insuredCompanies, eq(insuredCompanies.id, claims.companyId))
    .leftJoin(contracts, eq(contracts.id, claims.contractId))
    .leftJoin(partners, eq(partners.id, claims.partnerId))
    .where(eq(claims.id, id));
  if (!row) notFound();
  const { c, client, partner } = row;

  // Consultation par le cabinet : les messages du client sont marqués comme lus.
  await db
    .update(claimMessages)
    .set({ readByStaffAt: new Date() })
    .where(and(eq(claimMessages.claimId, id), eq(claimMessages.author, 'client'), isNull(claimMessages.readByStaffAt)));

  const [canClaims, canTransmit, canContracts, messages, requests, history, transmissions, files, statuses, summary] = await Promise.all([
    hasEc(user, 'ec:claims'),
    hasEc(user, 'ec:transmit'),
    hasEc(user, 'ec:contracts'),
    db
      .select({ m: claimMessages, author: users.name })
      .from(claimMessages)
      .leftJoin(users, eq(users.id, claimMessages.userId))
      .where(eq(claimMessages.claimId, id))
      .orderBy(asc(claimMessages.createdAt)),
    db.select().from(claimDocumentRequests).where(eq(claimDocumentRequests.claimId, id)).orderBy(desc(claimDocumentRequests.createdAt)),
    db
      .select({ h: claimStatusHistory, author: users.name })
      .from(claimStatusHistory)
      .leftJoin(users, eq(users.id, claimStatusHistory.userId))
      .where(eq(claimStatusHistory.claimId, id))
      .orderBy(desc(claimStatusHistory.createdAt)),
    db.select().from(partnerTransmissions).where(eq(partnerTransmissions.claimId, id)).orderBy(desc(partnerTransmissions.createdAt)).limit(50),
    db.select().from(clientFiles).where(and(eq(clientFiles.claimId, id), isNull(clientFiles.deletedAt))).orderBy(asc(clientFiles.createdAt)),
    db.select().from(claimClientStatuses).orderBy(asc(claimClientStatuses.position)),
    buildSummary(c),
  ]);
  const validated = c.declarationState === 'validated';
  const apiTransmission = supportsOp(partner, 'submit_claim');
  const partnerData = (c.partnerData ?? {}) as Record<string, unknown>;
  const partnerInfo = Object.keys(PARTNER_INFO_LABELS).filter((k) => partnerData[k] !== undefined);
  const currentStatus = statuses.find((s) => s.id === c.clientStatusId);

  return (
    <>
      <PageHeader
        title={`Dossier ${c.reference}`}
        back={{ href: '/admin/espace-client/sinistres', label: 'Sinistres' }}
        description={
          <>
            <Link className="link" href={`/admin/espace-client/clients/${client.id}`}>{[client.firstName, client.lastName].filter(Boolean).join(' ') || client.email}</Link>
            {row.company ? ` · ${row.company}` : ''}
            {row.contract ? (
              <>
                {' · '}
                <Link className="link" href={`/admin/espace-client/contrats/${row.contract.id}`}>contrat {row.contract.number ?? row.contract.productLabel ?? ''}</Link>
              </>
            ) : (
              ' · sans contrat'
            )}
            {partner ? ` · ${partner.name}` : ''}
          </>
        }
        actions={
          canClaims &&
          validated &&
          (c.closedAt ? <RunButton action={reopenClaim.bind(null, c.id)}>Rouvrir le dossier</RunButton> : <RunButton action={closeClaimAction.bind(null, c.id)}>Clôturer le dossier</RunButton>)
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-line bg-white p-4">
          <p className="text-xs text-muted uppercase">Déclaration</p>
          <p className="font-bold">{DECLARATION_STATE_LABELS[c.declarationState]}</p>
          <p className="text-xs text-muted">{c.validatedAt ? `validée le ${dateFr(c.validatedAt)}` : `créée le ${dateFr(c.createdAt)}`}</p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-4">
          <p className="text-xs text-muted uppercase">Transmission</p>
          <TransmissionBadge state={c.transmissionState} />
          {c.externalClaimId && <p className="mt-1 text-xs">N° partenaire : <code>{c.externalClaimId}</code></p>}
          {c.transmissionError && <p className="mt-1 text-xs text-err">{c.transmissionError}</p>}
        </div>
        <div className="rounded-2xl border border-line bg-white p-4">
          <p className="text-xs text-muted uppercase">Statut communiqué par le partenaire</p>
          <p className="font-bold">{c.partnerStatusLabel ?? c.partnerStatusCode ?? '—'}</p>
          {c.partnerStatusAt && <p className="text-xs text-muted">le {dateFr(c.partnerStatusAt)}</p>}
        </div>
        <div className="rounded-2xl border border-line bg-white p-4">
          <p className="text-xs text-muted uppercase">Statut présenté au client</p>
          <p className="font-bold">{currentStatus?.label ?? '— (libellé neutre par défaut)'}</p>
          {c.closedAt && <Badge>Clôturé le {dateFr(c.closedAt)}</Badge>}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Échanges">
            <ol className="space-y-3">
              {messages.map(({ m, author }) => (
                <li key={m.id} className={`rounded-xl p-3 text-sm ${m.visibility === 'internal' ? 'border border-dashed border-amber-300 bg-amber-50' : m.author === 'client' ? 'bg-mist' : 'border border-line bg-white'}`}>
                  <p className="mb-1 text-xs text-muted">
                    {AUTHOR_LABELS[m.author] ?? m.author}
                    {author ? ` (${author})` : ''} · {dateFr(m.createdAt)}
                    {m.visibility === 'internal' && <strong className="ml-2 text-amber-800">Note interne — non visible du client</strong>}
                    {m.author === 'client' && m.partnerDelivery !== 'none' && ` · transmission au partenaire : ${m.partnerDelivery}`}
                  </p>
                  <p className="whitespace-pre-line">{m.body}</p>
                  {m.partnerDeliveryError && <p className="mt-1 text-xs text-err">{m.partnerDeliveryError}</p>}
                </li>
              ))}
              {!messages.length && <li className="text-sm text-muted">Aucun échange.</li>}
            </ol>
            {canClaims && validated && (
              <ActionForm action={postStaffMessage} submitLabel="Publier" resetOnSuccess className="mt-4">
                <input type="hidden" name="claimId" value={c.id} />
                <label className="block">
                  <span className="field-label">Message</span>
                  <textarea name="body" rows={4} required className="field-input" />
                </label>
                <fieldset className="mt-2 flex flex-wrap gap-4 text-sm">
                  <label className="flex items-center gap-2">
                    <input type="radio" name="visibility" value="client" defaultChecked /> Message au client
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="radio" name="visibility" value="internal" /> Note interne (cabinet uniquement)
                  </label>
                </fieldset>
                <p className="mt-1 text-xs text-muted">Un message du cabinet n’est pas présenté comme une décision de l’assureur.</p>
              </ActionForm>
            )}
          </Card>

          <Card title="Pièces demandées">
            <ul className="space-y-2 text-sm">
              {requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>{r.title}</strong> · {r.origin === 'partner' ? 'demandée par le partenaire' : r.origin === 'questionnaire' ? 'prévue par le questionnaire' : 'demandée par le cabinet'} ·{' '}
                    <Badge tone={r.status === 'open' ? 'bg-amber-100 text-amber-800' : undefined}>{REQUEST_LABELS[r.status]}</Badge>
                    {r.description && <span className="block text-xs text-muted">{r.description}</span>}
                    {r.transmissionError && <span className="block text-xs text-err">{r.transmissionError}</span>}
                  </span>
                  {canClaims && r.status === 'open' && (
                    <RunButton action={cancelDocumentRequest.bind(null, r.id)} className="text-sm text-err underline">Annuler</RunButton>
                  )}
                </li>
              ))}
              {!requests.length && <li className="text-muted">Aucune pièce demandée.</li>}
            </ul>
            {canClaims && validated && !c.closedAt && (
              <ActionForm action={requestDocument} submitLabel="Demander au client" resetOnSuccess className="mt-4">
                <input type="hidden" name="claimId" value={c.id} />
                <div className="grid gap-2 sm:grid-cols-2">
                  <input name="title" required placeholder="Document demandé" className="field-input" aria-label="Document demandé" />
                  <input name="description" placeholder="Précisions (facultatif)" className="field-input" aria-label="Précisions" />
                </div>
              </ActionForm>
            )}
          </Card>

          <Card title="Réponses du client">
            <dl className="divide-y divide-line text-sm">
              {summary.items.map((it) => (
                <div key={it.key} className="grid gap-1 py-2 sm:grid-cols-3">
                  <dt className="text-muted">{it.label}</dt>
                  <dd className="whitespace-pre-line sm:col-span-2">{it.skipped ? <em className="text-muted">Passée</em> : it.answered ? it.display : <em className="text-muted">Sans réponse</em>}</dd>
                </div>
              ))}
              {!summary.items.length && <p className="text-muted">Aucune réponse.</p>}
            </dl>
            {c.validatedSnapshot && (
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer font-semibold">Copie figée au moment de la validation</summary>
                <pre className="mt-2 max-h-96 overflow-auto rounded-xl bg-mist p-3 text-xs">{JSON.stringify(c.validatedSnapshot, null, 2)}</pre>
              </details>
            )}
          </Card>

          <div>
            <h2 className="mb-3 text-lg font-extrabold">Pièces et photographies</h2>
            <FilesTable files={files} canEdit={canContracts} />
            {canContracts && validated && (
              <Card title="Ajouter un document au dossier" className="mt-4">
                <DocumentUploadForm claimId={c.id} defaultKind="claim_document" />
              </Card>
            )}
          </div>
        </div>

        <div className="space-y-6">
          {validated && (canTransmit || canClaims) && (
            <Card title="Transmission au partenaire">
              {!partner && <p className="text-sm">Aucun partenaire associé : dossier traité par le cabinet.</p>}
              {partner && !apiTransmission && <p className="text-sm">Pas de transmission automatique configurée pour {partner.name} : transmettez la déclaration par le canal du partenaire, puis enregistrez sa confirmation.</p>}
              {canTransmit && apiTransmission && !['confirmed', 'sending'].includes(c.transmissionState) && (
                <ActionForm action={transmitClaimNow} submitLabel={c.transmissionState === 'pending' ? 'Transmettre maintenant' : 'Relancer la transmission'} inlineSubmit className="mt-3">
                  <input type="hidden" name="claimId" value={c.id} />
                  {c.transmissionState === 'uncertain' && (
                    <label className="mb-2 flex items-start gap-2 text-sm">
                      <input type="checkbox" name="verified" className="mt-1" />
                      J’ai vérifié auprès du partenaire que la déclaration n’a pas été reçue (évite un doublon).
                    </label>
                  )}
                  <input name="note" placeholder="Note (facultatif)" className="field-input mb-2" aria-label="Note" />
                </ActionForm>
              )}
              {canTransmit && c.transmissionState !== 'confirmed' && c.transmissionState !== 'sending' && (
                <details className="mt-4 text-sm">
                  <summary className="cursor-pointer font-semibold">Enregistrer une confirmation reçue hors API</summary>
                  <ActionForm action={recordManualConfirmation} submitLabel="Enregistrer la confirmation" inlineSubmit className="mt-2 space-y-2">
                    <input type="hidden" name="claimId" value={c.id} />
                    <input name="externalId" placeholder="N° de dossier chez le partenaire" className="field-input" aria-label="Numéro de dossier" />
                    <textarea name="note" required rows={2} placeholder="Comment le partenaire a-t-il confirmé la réception ? (courriel du…, extranet…)" className="field-input" aria-label="Justification" />
                  </ActionForm>
                </details>
              )}
              {canTransmit && ['pending', 'failed', 'uncertain', 'none'].includes(c.transmissionState) && (
                <div className="mt-3">
                  <RunButton action={setManualHandling.bind(null, c.id)} className="link text-sm">Passer en traitement manuel</RunButton>
                </div>
              )}
              {c.externalClaimId && partner && supportsOp(partner, 'get_claim') && (
                <div className="mt-3">
                  <RunButton action={syncClaimNow.bind(null, c.id)}>Synchroniser avec le partenaire</RunButton>
                  {c.lastSyncedAt && <p className="mt-1 text-xs text-muted">Dernière synchronisation : {dateFr(c.lastSyncedAt)}</p>}
                </div>
              )}
            </Card>
          )}

          {validated && canClaims && (
            <Card title="Statuts">
              <ActionForm action={setClaimClientStatus} submitLabel="Mettre à jour" inlineSubmit className="space-y-2">
                <input type="hidden" name="claimId" value={c.id} />
                <label className="block">
                  <span className="field-label">Statut présenté au client</span>
                  <select name="clientStatusId" defaultValue={c.clientStatusId ?? ''} className="field-input">
                    <option value="">— Libellé neutre par défaut —</option>
                    {statuses.map((s) => (
                      <option key={s.id} value={s.id}>{s.label}</option>
                    ))}
                  </select>
                </label>
                <input name="note" placeholder="Note interne (facultatif)" className="field-input" aria-label="Note" />
              </ActionForm>
              {!statuses.length && (
                <p className="mt-2 text-xs text-muted">
                  Aucun statut configuré : <Link className="link" href="/admin/espace-client/parametres">les définir</Link>.
                </p>
              )}
              <details className="mt-4 text-sm">
                <summary className="cursor-pointer font-semibold">Saisir un statut communiqué par le partenaire</summary>
                <ActionForm action={recordPartnerStatus} submitLabel="Enregistrer" inlineSubmit className="mt-2 space-y-2">
                  <input type="hidden" name="claimId" value={c.id} />
                  <input name="code" placeholder="Code (tel que communiqué)" className="field-input" aria-label="Code" />
                  <input name="label" placeholder="Libellé (tel que communiqué)" className="field-input" aria-label="Libellé" />
                  <p className="text-xs text-muted">Reproduit sans modification ; la correspondance vers le statut client s’applique si elle est configurée.</p>
                </ActionForm>
              </details>
            </Card>
          )}

          {partnerInfo.length > 0 && (
            <Card title="Informations du partenaire">
              <dl className="space-y-2 text-sm">
                {partnerInfo.map((k) => (
                  <div key={k}>
                    <dt className="text-muted">{PARTNER_INFO_LABELS[k]}</dt>
                    <dd className="whitespace-pre-line">{show(partnerData[k])}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}

          <Card title="Historique">
            <ol className="space-y-2 text-sm">
              {history.map(({ h, author }) => (
                <li key={h.id}>
                  <span className="text-xs text-muted">
                    {dateFr(h.createdAt)} · {KIND_LABELS[h.kind] ?? h.kind} · {author ?? (h.source === 'partner' ? 'partenaire' : h.source === 'client' ? 'client' : h.source)}
                  </span>
                  <span className="block">{h.label}</span>
                  {h.note && <span className="block text-xs text-muted">{h.note}</span>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      {transmissions.length > 0 && (
        <>
          <h2 className="mt-8 mb-3 text-lg font-extrabold">Appels au partenaire</h2>
          <Table head={['Date', 'Opération', 'Statut', 'HTTP', 'Tentatives', 'Détail']}>
            {transmissions.map((t) => (
              <tr key={t.id}>
                <td className={td}>{dateFr(t.createdAt)}</td>
                <td className={td}>{t.operation}</td>
                <td className={td}>{t.status}</td>
                <td className={td}>{t.responseStatus ?? '—'}</td>
                <td className={td}>{t.attempts}</td>
                <td className={td}>
                  {t.error && <span className="block text-xs text-err">{t.error}</span>}
                  {t.externalId && <span className="block text-xs">ID : {t.externalId}</span>}
                </td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </>
  );
}
