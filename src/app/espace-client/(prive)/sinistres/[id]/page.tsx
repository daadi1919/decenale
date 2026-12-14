import Link from 'next/link';
import { notFound } from 'next/navigation';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { claimClientStatuses, claimDocumentRequests, clientFiles, partners } from '@/lib/db/schema';
import { requireClient } from '@/lib/espace-client/client-auth';
import { buildSummary, claimDefinition, claimMessagesFor, ClaimError, engineContextFor, getOwnedClaim, loadAnswers } from '@/lib/espace-client/claims';
import { computeState } from '@/lib/espace-client/questionnaire/engine';
import { markClaimRead } from '@/lib/espace-client/actions/client';
import { clientFacingState } from '@/lib/espace-client/config';
import { PARTNER_INFO_LABELS } from '@/lib/espace-client/processing';
import { getEcSettings } from '@/lib/espace-client/server';
import { effectiveRules } from '@/lib/espace-client/uploads';
import { ClaimChat } from '@/components/espace-client/ClaimChat';
import { ReplyBox } from '@/components/espace-client/ReplyBox';
import { FileChip, type UploadLimits } from '@/components/espace-client/forms';
import { EcCard, EcTitle, Pill, dateFr } from '@/components/espace-client/ui';

export const metadata = { title: 'Ma déclaration' };

const AUTHOR: Record<string, string> = {
  system: 'Message automatique',
  assistant: 'Assistant (message automatique)',
  client: 'Vous',
  staff: 'Cabinet',
  partner: 'Partenaire',
};

const show = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export default async function SinistrePage({ params, searchParams }: PageProps<'/espace-client/sinistres/[id]'>) {
  const { id } = await params;
  const sp = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const me = await requireClient();
  let claim;
  try {
    claim = await getOwnedClaim(me.id, id);
  } catch (e) {
    if (e instanceof ClaimError) notFound();
    throw e;
  }
  if (claim.declarationState === 'abandoned') notFound();
  const settings = await getEcSettings();

  if (claim.declarationState === 'draft') {
    const def = claimDefinition(claim);
    const ctx = await engineContextFor(claim);
    const answers = await loadAnswers(claim.id);
    const state = computeState(def, answers, ctx);
    const files = await db.select().from(clientFiles).where(and(eq(clientFiles.claimId, claim.id), isNull(clientFiles.deletedAt))).orderBy(asc(clientFiles.createdAt));
    const limits: Record<string, UploadLimits> = {};
    for (const q of def.questions) {
      if (q.type !== 'file_upload' && q.type !== 'image_upload') continue;
      const r = effectiveRules(settings.uploads, q.upload, q.type === 'image_upload');
      limits[q.key] = { accept: r.allowedTypes, maxBytes: r.maxBytes, maxFiles: r.maxFiles, imagesOnly: q.type === 'image_upload', capture: Boolean(q.upload?.capture) };
    }
    return (
      <div className="mx-auto max-w-3xl">
        <EcTitle title="Déclaration de sinistre" back={{ href: '/espace-client/sinistres', label: 'Mes sinistres' }} />
        <ClaimChat
          claimId={claim.id}
          def={def}
          initialAnswers={answers}
          initialState={state}
          initialFiles={files.map((f) => ({ id: f.id, filename: f.filename, contentType: f.contentType, size: f.size, questionKey: f.questionKey }))}
          ctx={{ contracts: ctx.contracts }}
          limits={limits}
          validationText={settings.validationText}
          today={new Date().toISOString().slice(0, 10)}
        />
      </div>
    );
  }

  await markClaimRead(claim.id);
  const [{ items, files }, messages, requests, statusRow, partner] = await Promise.all([
    buildSummary(claim),
    claimMessagesFor(claim.id, false),
    db.select().from(claimDocumentRequests).where(eq(claimDocumentRequests.claimId, claim.id)).orderBy(asc(claimDocumentRequests.createdAt)),
    claim.clientStatusId ? db.select().from(claimClientStatuses).where(eq(claimClientStatuses.id, claim.clientStatusId)) : Promise.resolve([]),
    claim.partnerId ? db.select({ name: partners.name }).from(partners).where(eq(partners.id, claim.partnerId)) : Promise.resolve([]),
  ]);
  const snapshot = (claim.validatedSnapshot ?? {}) as { answers?: { key: string; label: string; display: string; type: string }[] };
  const recap = snapshot.answers?.length ? snapshot.answers : items.map((i) => ({ key: i.key, label: i.label, display: i.display, type: i.type }));
  const filesByMessage = new Map<string, typeof files>();
  for (const f of files) if (f.messageId) filesByMessage.set(f.messageId, [...(filesByMessage.get(f.messageId) ?? []), f]);
  const declarationFiles = files.filter((f) => f.questionKey && f.visibleToClient);
  const staffFiles = files.filter((f) => !f.questionKey && !f.messageId && f.visibleToClient);
  const openRequests = requests.filter((r) => r.status === 'open');
  const partnerData = (claim.partnerData ?? {}) as Record<string, unknown>;
  const partnerInfo = Object.keys(PARTNER_INFO_LABELS).filter((k) => partnerData[k] !== undefined);
  const r = effectiveRules(settings.uploads, null, false);
  const replyLimits: UploadLimits = { accept: r.allowedTypes, maxBytes: r.maxBytes, maxFiles: r.maxFiles, imagesOnly: false, capture: true };
  const partnerName = partner[0]?.name ?? 'Partenaire';

  return (
    <>
      <EcTitle title={`Dossier ${claim.reference}`} back={{ href: '/espace-client/sinistres', label: 'Mes sinistres' }} />
      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-6">
          {openRequests.length > 0 && (
            <EcCard title="Documents demandés">
              <ul className="list-disc pl-5 text-sm">
                {openRequests.map((q) => (
                  <li key={q.id}>
                    <span className="font-semibold">{q.title}</span>
                    {q.description && <span className="block text-muted">{q.description}</span>}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-sm text-muted">Transmettez-les avec le formulaire de réponse ci-dessous.</p>
            </EcCard>
          )}
          <EcCard title="Échanges">
            {messages.length === 0 ? (
              <p className="text-sm text-muted">Aucun message.</p>
            ) : (
              <ol className="space-y-4">
                {messages.map((m) => {
                  const mine = m.author === 'client';
                  const attached = filesByMessage.get(m.id) ?? [];
                  return (
                    <li key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                      <div className={`max-w-[90%] rounded-2xl px-4 py-3 ${mine ? 'bg-brand text-white' : m.author === 'system' || m.author === 'assistant' ? 'bg-mist' : 'bg-white ring-1 ring-line'}`}>
                        <p className={`text-xs font-bold ${mine ? 'text-white/80' : 'text-muted'}`}>
                          {m.author === 'partner' ? partnerName : AUTHOR[m.author]} · {dateFr(m.createdAt, true)}
                        </p>
                        <p className="mt-1 text-sm whitespace-pre-line">{m.body}</p>
                        {attached.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {attached.map((f) => (
                              <FileChip key={f.id} file={{ id: f.id, filename: f.filename, contentType: f.contentType, size: f.size }} />
                            ))}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </EcCard>
          {!claim.closedAt ? (
            <section id="repondre" aria-labelledby="repondre-titre">
              <h2 id="repondre-titre" className="mb-2 text-lg font-extrabold text-navy">
                Répondre ou ajouter un document
              </h2>
              <ReplyBox claimId={claim.id} limits={replyLimits} requests={openRequests.map((q) => ({ id: q.id, title: q.title }))} defaultRequestId={typeof sp.demande === 'string' ? sp.demande : undefined} />
            </section>
          ) : (
            <p className="rounded-2xl bg-white p-4 text-sm text-muted">Ce dossier est clôturé. Pour toute question, contactez le cabinet.</p>
          )}
        </div>
        <aside className="space-y-6">
          <EcCard title="Suivi">
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-muted">État</dt>
                <dd>
                  <Pill>{clientFacingState(claim, statusRow[0]?.label)}</Pill>
                </dd>
              </div>
              {statusRow[0]?.description && <p className="text-muted">{statusRow[0].description}</p>}
              {claim.partnerStatusLabel && (
                <div>
                  <dt className="text-muted">Statut communiqué par {partnerName}</dt>
                  <dd className="font-semibold">{claim.partnerStatusLabel}</dd>
                </div>
              )}
              {claim.transmissionState === 'confirmed' && claim.externalClaimId && (
                <div>
                  <dt className="text-muted">Numéro de dossier chez {partnerName}</dt>
                  <dd className="font-semibold">{claim.externalClaimId}</dd>
                </div>
              )}
              <div>
                <dt className="text-muted">Déclaration validée le</dt>
                <dd>{dateFr(claim.validatedAt, true)}</dd>
              </div>
              {claim.closedAt && (
                <div>
                  <dt className="text-muted">Clôturé le</dt>
                  <dd>{dateFr(claim.closedAt)}</dd>
                </div>
              )}
            </dl>
          </EcCard>
          {partnerInfo.length > 0 && (
            <EcCard title={`Informations de ${partnerName}`}>
              <dl className="space-y-2 text-sm">
                {partnerInfo.map((k) => (
                  <div key={k}>
                    <dt className="text-muted">{PARTNER_INFO_LABELS[k]}</dt>
                    <dd className="whitespace-pre-line">{show(partnerData[k])}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-xs text-muted">Informations transmises par le partenaire, reproduites sans modification.</p>
            </EcCard>
          )}
          <EcCard title="Ma déclaration">
            <dl className="space-y-2 text-sm">
              {recap
                .filter((a) => a.type !== 'info')
                .map((a) => (
                  <div key={a.key}>
                    <dt className="text-muted">{a.label}</dt>
                    <dd className="whitespace-pre-line">{a.display || '—'}</dd>
                  </div>
                ))}
            </dl>
            {declarationFiles.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {declarationFiles.map((f) => (
                  <FileChip key={f.id} file={{ id: f.id, filename: f.filename, contentType: f.contentType, size: f.size }} />
                ))}
              </div>
            )}
          </EcCard>
          {staffFiles.length > 0 && (
            <EcCard title="Documents du dossier">
              <div className="flex flex-wrap gap-2">
                {staffFiles.map((f) => (
                  <FileChip key={f.id} file={{ id: f.id, filename: f.filename, contentType: f.contentType, size: f.size }} />
                ))}
              </div>
            </EcCard>
          )}
          <p className="text-xs text-muted">
            Les messages automatiques ne constituent pas une décision de l’assureur.{' '}
            <Link href="/espace-client/echanges" className="link">
              Tous mes échanges
            </Link>
          </p>
        </aside>
      </div>
    </>
  );
}
