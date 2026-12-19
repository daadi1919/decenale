import Link from 'next/link';
import { notFound } from 'next/navigation';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { leadEvents, leads, users, veilleCampaigns, veilleCompanies, veilleEvents, veilleOpportunities } from '@/lib/db/schema';
import { requireUser } from '@/lib/auth/session';
import { MailHistoryCard } from '@/components/admin/emailing/MailHistoryCard';
import { can } from '@/lib/auth/permissions';
import { LEAD_ORIGIN_LABELS, LEAD_ORIGIN_TONES, LEAD_STATUSES, LEAD_TYPE_LABELS, statusLabel, statusTone } from '@/lib/leads/status';
import { eventLabel } from '@/lib/veille/types';
import { addLeadNoteAction, anonymizeLeadAction, deleteLeadAction, updateLeadStatusAction } from '@/lib/admin/lead-actions';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { Badge, Card, PageHeader } from '@/components/admin/ui';
import { LeadFinalization } from '@/components/admin/espace-client/LeadFinalization';
import { hasEc } from '@/lib/espace-client/server';

const EVENT_LABELS = {
  created: 'Demande reçue',
  completed: 'Précisions ajoutées par le prospect',
  status_changed: 'Statut modifié',
  note: 'Note interne',
  assigned: 'Assignation',
  anonymized: 'Données anonymisées',
  notification: 'Notification envoyée',
  veille_transfer: 'Opportunité de veille rattachée',
} as const;

const fmt = (d: Date) => d.toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const display = (v: unknown) => (Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'Oui' : 'Non') : v === undefined || v === null || v === '' ? '' : String(v));

export default async function LeadPage(props: PageProps<'/admin/demandes/[id]'>) {
  const user = await requireUser('leads:read');
  const { id } = await props.params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [lead] = await db.select().from(leads).where(eq(leads.id, id));
  if (!lead) notFound();
  const events = await db
    .select({ e: leadEvents, author: users.name })
    .from(leadEvents)
    .leftJoin(users, eq(users.id, leadEvents.userId))
    .where(eq(leadEvents.leadId, id))
    .orderBy(asc(leadEvents.createdAt));
  // Opportunités de veille rattachées (origine sortante, ou entrante complétée par la veille).
  const veilleLinks = await db
    .select({ o: veilleOpportunities, company: veilleCompanies.name, companyId: veilleCompanies.id, campaign: veilleCampaigns.name, eventType: veilleEvents.type })
    .from(veilleOpportunities)
    .innerJoin(veilleCompanies, eq(veilleCompanies.id, veilleOpportunities.companyId))
    .leftJoin(veilleCampaigns, eq(veilleCampaigns.id, veilleOpportunities.campaignId))
    .leftJoin(veilleEvents, eq(veilleEvents.id, veilleOpportunities.eventId))
    .where(eq(veilleOpportunities.leadId, id));

  const canWrite = can(user.role, 'leads:write');
  const canDelete = can(user.role, 'leads:delete');
  const canManageClients = (await hasEc(user, 'ec:clients')) && (await hasEc(user, 'ec:contracts'));
  const steps = lead.formSnapshot ?? [];
  const known = new Set(steps.flatMap((s) => s.fields.map((f) => f.key)));
  const extra = Object.entries(lead.data).filter(([k]) => !known.has(k));
  const phone = lead.phone?.replace(/[^\d+]/g, '');

  return (
    <>
      <PageHeader
        title={lead.companyName || [lead.firstName, lead.lastName].filter(Boolean).join(' ') || lead.reference}
        back={{ href: '/admin/demandes', label: 'Demandes' }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono font-bold text-navy">{lead.reference}</span>
            <Badge>{LEAD_TYPE_LABELS[lead.type]}</Badge>
            <Badge tone={LEAD_ORIGIN_TONES[lead.origin]}>{LEAD_ORIGIN_LABELS[lead.origin]}</Badge>
            <Badge tone={statusTone(lead.status)}>{statusLabel(lead.status)}</Badge>
            <span>reçue le {fmt(lead.createdAt)}</span>
            {!lead.completedAt && lead.type === 'quote' && <Badge tone="bg-amber-100 text-amber-800">Précisions non renseignées</Badge>}
          </span>
        }
        actions={
          !lead.anonymizedAt && (
            <>
              {phone && <a href={`tel:${phone}`} className="btn btn-sm">Appeler</a>}
              {lead.email && <a href={`mailto:${lead.email}?subject=${encodeURIComponent(`Votre demande ${lead.reference}`)}`} className="btn-secondary btn-sm">E-mail</a>}
            </>
          )
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid content-start gap-5">
          {lead.anonymizedAt ? (
            <Card><p className="text-muted">Les données personnelles de cette demande ont été effacées le {fmt(lead.anonymizedAt)}.</p></Card>
          ) : (
            <>
              {steps.map((s) => {
                const rows = s.fields.filter((f) => f.type !== 'consent').map((f) => [f.label, display(lead.data[f.key])] as const).filter(([, v]) => v);
                if (!rows.length) return null;
                return (
                  <Card key={s.id} title={s.title}>
                    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[minmax(0,14rem)_1fr]">
                      {rows.map(([k, v]) => (
                        <div key={k} className="contents">
                          <dt className="text-muted">{k}</dt>
                          <dd className="font-semibold break-words whitespace-pre-line">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </Card>
                );
              })}
              {extra.length > 0 && (
                <Card title="Autres informations">
                  <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[minmax(0,14rem)_1fr]">
                    {extra.map(([k, v]) => (
                      <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="font-semibold">{display(v)}</dd></div>
                    ))}
                  </dl>
                </Card>
              )}
              {veilleLinks.length > 0 && (
                <Card title="Veille et prospection">
                  {lead.origin === 'outbound' && (
                    <p className="mb-3 rounded-xl bg-violet-50 p-3 text-sm text-violet-900">
                      Prospect sortant détecté par la veille : cette entreprise n’a pas demandé de devis.
                    </p>
                  )}
                  <ul className="grid gap-2 text-sm">
                    {veilleLinks.map((v) => (
                      <li key={v.o.id} className="flex flex-wrap items-center gap-2">
                        <Link href={`/admin/veille/opportunites/${v.o.id}`} className="font-mono font-bold text-navy hover:underline">{v.o.reference}</Link>
                        <span>{v.eventType ? eventLabel(v.eventType) : 'Sans événement déclencheur'}</span>
                        {v.campaign && <Badge>Campagne : {v.campaign}</Badge>}
                        <Link href={`/admin/veille/entreprises/${v.companyId}`} className="link">Fiche entreprise</Link>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              <Card title={lead.origin === 'outbound' ? 'Origine' : 'Consentement et origine'}>
                <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[minmax(0,14rem)_1fr]">
                  <dt className="text-muted">Consentement</dt>
                  <dd>
                    {lead.consentAt
                      ? <>{fmt(lead.consentAt)} — « {steps.flatMap((s) => s.fields).find((f) => f.type === 'consent')?.label ?? lead.consentText} »</>
                      : <em className="text-muted">Aucun : prospect sortant, sans formulaire rempli</em>}
                  </dd>
                  {Object.entries(lead.source).map(([k, v]) => (
                    <div key={k} className="contents"><dt className="text-muted">{k === 'page' ? 'Page d’envoi' : k}</dt><dd>{v}</dd></div>
                  ))}
                  {lead.siren && (
                    <>
                      <dt className="text-muted">Annuaire</dt>
                      <dd><a className="link" target="_blank" rel="noopener noreferrer" href={`https://annuaire-entreprises.data.gouv.fr/entreprise/${lead.siren}`}>Fiche publique de l’entreprise ↗</a></dd>
                    </>
                  )}
                </dl>
              </Card>
            </>
          )}
        </div>

        <div className="grid content-start gap-5">
          <LeadFinalization lead={lead} canFinalize={canWrite && canManageClients} canManageClients={canManageClients} />
          {canWrite && !lead.anonymizedAt && (
            <Card title="Suivi">
              <ActionForm action={updateLeadStatusAction.bind(null, lead.id)} submitLabel="Mettre à jour" inlineSubmit submitClassName="btn btn-sm mt-3 w-full">
                <label className="block text-sm font-semibold" htmlFor="status">Statut</label>
                <select id="status" name="status" defaultValue={lead.status} className="field-input mt-1 min-h-10 py-2 text-sm">
                  {LEAD_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
                {lead.status !== 'won' && <p className="mt-1 text-xs text-muted">« Gagné » s’applique depuis la finalisation du contrat.</p>}
                <label className="mt-3 block text-sm font-semibold" htmlFor="status-note">Commentaire (facultatif)</label>
                <textarea id="status-note" name="note" rows={2} className="field-input mt-1 text-sm" />
              </ActionForm>
            </Card>
          )}
          {canWrite && !lead.anonymizedAt && (
            <Card title="Ajouter une note interne">
              <ActionForm action={addLeadNoteAction.bind(null, lead.id)} submitLabel="Ajouter la note" inlineSubmit resetOnSuccess submitClassName="btn-secondary btn-sm mt-3 w-full">
                <label htmlFor="note" className="sr-only">Note</label>
                <textarea id="note" name="note" rows={3} required className="field-input text-sm" placeholder="Compte rendu d’appel, pièces reçues…" />
              </ActionForm>
            </Card>
          )}
          <MailHistoryCard leadId={lead.id} />
          <Card title="Historique">
            <ol className="grid gap-3 text-sm">
              {events.map(({ e, author }) => (
                <li key={e.id} className="border-l-2 border-line pl-3">
                  <p className="font-bold text-navy">
                    {EVENT_LABELS[e.type]}
                    {e.type === 'status_changed' && e.toStatus && <> : {e.fromStatus ? `${statusLabel(e.fromStatus)} → ` : ''}{statusLabel(e.toStatus)}</>}
                  </p>
                  {e.note && <p className="whitespace-pre-line">{e.note}</p>}
                  <p className="text-xs text-muted">{fmt(e.createdAt)}{author ? ` · ${author}` : ''}</p>
                </li>
              ))}
            </ol>
          </Card>
          {canDelete && (
            <Card title="Données personnelles">
              <p className="mb-3 text-sm text-muted">Droit à l’effacement : l’anonymisation supprime l’identité, les coordonnées et les réponses en conservant la statistique.</p>
              <div className="flex flex-wrap gap-2">
                {!lead.anonymizedAt && <DangerButton action={anonymizeLeadAction.bind(null, lead.id)} label="Anonymiser" confirmLabel="Confirmer l’anonymisation" />}
                <DangerButton action={deleteLeadAction.bind(null, lead.id)} label="Supprimer" />
              </div>
            </Card>
          )}
        </div>
      </div>
      <p className="mt-6 text-sm"><Link href="/admin/demandes" className="link">← Toutes les demandes</Link></p>
    </>
  );
}
