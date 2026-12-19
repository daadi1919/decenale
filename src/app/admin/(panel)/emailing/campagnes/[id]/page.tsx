import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { canCampaign } from '@/lib/emailing/config';
import { getMailSettings, getProviderRow, hasMail, loadProvider, requireMail } from '@/lib/emailing/server';
import { getCampaign, listListsLite, listTemplatesLite } from '@/lib/emailing/queries';
import { BLOCKING, campaignRecap } from '@/lib/emailing/engine/campaign';
import { INELIGIBLE_LABELS } from '@/lib/emailing/engine/eligibility';
import {
  activateCampaignAction,
  applyLatestVersionAction,
  archiveCampaignAction,
  cancelCampaignAction,
  deleteCampaignAction,
  pauseCampaignAction,
  resumeCampaignAction,
  saveCampaignAction,
} from '@/lib/emailing/actions/campaigns';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Card, PageHeader } from '@/components/admin/ui';
import { CampaignFields } from '@/components/admin/emailing/CampaignFields';
import { CampaignStatus, fmtDate, nf, Progress, Stat } from '@/components/admin/emailing/ui';

export default async function CampaignPage(props: PageProps<'/admin/emailing/campagnes/[id]'>) {
  const user = await requireMail('mail:read');
  const { id } = await props.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const data = await getCampaign(id);
  if (!data) notFound();
  const { c, lists, version, template, stats, errors } = data;
  const s = await getMailSettings();
  const [templates, allLists, prov, canEdit, canSend] = await Promise.all([listTemplatesLite(), listListsLite(), getProviderRow(s.activeProvider), hasMail(user, 'mail:campaigns'), hasMail(user, 'mail:send')]);
  const handle = await loadProvider(c.providerKey);
  const recap = c.status === 'draft' ? await campaignRecap(db, c, s, handle, new Date()) : null;
  const blocking = recap?.problems.filter(BLOCKING) ?? [];
  const newerVersion = template && version && template.currentVersion > version.version;

  return (
    <>
      <PageHeader
        title={c.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <CampaignStatus status={c.status} /> {c.providerKey}
            {version && <span>· modèle « {template?.name} » v{version.version}</span>}
            {c.confirmedAt && <span>· activée le {fmtDate(c.confirmedAt)}</span>}
          </span>
        }
        back={{ href: '/admin/emailing/campagnes', label: 'Campagnes' }}
        actions={
          <div className="flex flex-wrap gap-2">
            {canSend && canCampaign('pause', c.status) && <RunButton action={pauseCampaignAction.bind(null, c.id)}>Mettre en pause</RunButton>}
            {canSend && canCampaign('resume', c.status) && <RunButton action={resumeCampaignAction.bind(null, c.id)} className="btn btn-sm">Reprendre</RunButton>}
            {canSend && canCampaign('cancel', c.status) && <DangerButton action={cancelCampaignAction.bind(null, c.id)} label="Annuler la campagne" confirmLabel="Confirmer l’annulation" />}
            {canEdit && canCampaign('archive', c.status) && !c.archivedAt && <RunButton action={archiveCampaignAction.bind(null, c.id)}>Archiver</RunButton>}
            {canEdit && c.status === 'draft' && <DangerButton action={deleteCampaignAction.bind(null, c.id)} />}
          </div>
        }
      />
      {c.lastError && <p role="alert" className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">{c.lastError}</p>}

      {c.status !== 'draft' && (
        <div className="mb-6 grid gap-4">
          <Card title="Résultats">
            <Progress value={stats.processed} max={stats.total} label="e-mails traités" detail={`${nf(stats.pending)} en attente`} />
            <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
              <Stat label="Destinataires" value={nf(stats.total)} />
              <Stat label="Acceptés" value={nf(stats.accepted)} hint="Accepté ≠ distribué" />
              <Stat label="Distribués" value={nf(stats.delivered)} />
              <Stat label="Rejets" value={nf(stats.bounced)} />
              <Stat label="Plaintes" value={nf(stats.complained)} />
              <Stat label="Échecs" value={nf(stats.failed)} />
              <Stat label="À vérifier" value={nf(stats.uncertain)} />
              <Stat label="Annulés / désinscrits" value={nf(stats.cancelled)} />
            </div>
            <p className="mt-3 text-sm">
              <Link className="link" href={`/admin/emailing/historique?campagne=${c.id}`}>Voir l’historique détaillé</Link>
            </p>
            {errors.length > 0 && (
              <ul className="mt-3 grid gap-1 text-xs text-err">
                {errors.map((e) => (
                  <li key={e.error}>{nf(e.n)}× {e.error}</li>
                ))}
              </ul>
            )}
          </Card>
          {newerVersion && canSend && (
            <Card title="Nouvelle version du modèle disponible">
              <p className="mb-3 text-sm">La campagne utilise la version {version.version} ; le modèle est en version {template.currentVersion}. Les messages déjà envoyés ne changent pas ; appliquer la nouvelle version ne concerne que les messages jamais tentés.</p>
              <RunButton action={applyLatestVersionAction.bind(null, c.id)} className="btn btn-sm">Appliquer la version {template.currentVersion}</RunButton>
            </Card>
          )}
        </div>
      )}

      {recap && (
        <Card title="Récapitulatif avant activation" className="mb-6">
          <div className="grid gap-4 md:grid-cols-2">
            <dl className="grid gap-1 text-sm">
              <div><dt className="inline text-muted">Listes : </dt><dd className="inline">{lists.map((l) => l.name).join(', ') || '—'}</dd></div>
              <div><dt className="inline text-muted">Modèle : </dt><dd className="inline">{recap.template ? `${recap.template.name} (v${recap.template.version}) — « ${recap.template.subject} »` : '—'}</dd></div>
              <div><dt className="inline text-muted">Expéditeur : </dt><dd className="inline">{recap.sender}</dd></div>
              <div><dt className="inline text-muted">Fournisseur : </dt><dd className="inline">{handle ? `${handle.provider.label}${handle.provider.real ? ' — envois réels' : ''}` : 'non configuré'}</dd></div>
              <div><dt className="inline text-muted">Contacts dans les listes : </dt><dd className="inline">{nf(recap.audience.total)}</dd></div>
              <div><dt className="inline text-muted">Destinataires autorisés : </dt><dd className="inline font-bold">{nf(recap.audience.authorized.length)}</dd></div>
              <div><dt className="inline text-muted">Exclus : </dt><dd className="inline">{nf(recap.excludedTotal)}</dd></div>
              <div><dt className="inline text-muted">Rythme : </dt><dd className="inline">{nf(recap.perDay)} / jour au plus · reste aujourd’hui {nf(recap.dailyRemaining)}{recap.monthlyRemaining != null ? ` · reste ce mois ${nf(recap.monthlyRemaining)}` : ''}</dd></div>
              <div><dt className="inline text-muted">Fin estimée : </dt><dd className="inline">{fmtDate(recap.estimatedEnd, false)}</dd></div>
            </dl>
            <div>
              {recap.excludedTotal > 0 && (
                <>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Motifs d’exclusion</h3>
                  <ul className="mt-1 text-sm">
                    {Object.entries(recap.audience.excluded).map(([k, n]) => (
                      <li key={k}>{nf(n ?? 0)} — {k === 'duplicate_email' ? 'adresse en double' : (INELIGIBLE_LABELS[k as keyof typeof INELIGIBLE_LABELS] ?? k)}</li>
                    ))}
                  </ul>
                </>
              )}
              {recap.problems.length > 0 && (
                <ul role="alert" className="mt-3 list-disc rounded-xl bg-amber-50 py-2 pl-8 pr-3 text-sm text-amber-900">
                  {recap.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          {canSend && blocking.length === 0 && (
            <ActionForm action={activateCampaignAction.bind(null, c.id)} submitLabel={handle?.provider.real ? 'Activer la campagne (envois réels)' : 'Activer la campagne'} className="mt-4 grid gap-2 border-t border-line pt-4 text-sm">
              <label className="flex items-start gap-2">
                <input type="checkbox" name="confirmRecap" required className="mt-1" /> J’ai vérifié le récapitulatif : {nf(recap.audience.authorized.length)} destinataire(s), modèle v{recap.template?.version}, expéditeur {recap.sender}.
              </label>
              <label className="flex items-start gap-2">
                <input type="checkbox" name="confirmConsent" required className="mt-1" /> Je confirme que ces destinataires ont accepté de recevoir nos e-mails (justificatifs enregistrés) et que chaque e-mail permet de se désinscrire.
              </label>
              <label className="flex items-start gap-2">
                <input type="checkbox" name="startNow" defaultChecked className="mt-1" /> Lancer un premier traitement immédiatement (sinon au prochain passage planifié).
              </label>
            </ActionForm>
          )}
        </Card>
      )}

      <Card title={c.status === 'draft' ? 'Paramètres' : 'Paramètres d’envoi'}>
        {canEdit && canCampaign('edit', c.status) ? (
          <ActionForm action={saveCampaignAction.bind(null, c.id)}>
            <CampaignFields c={c} templates={templates} lists={allLists} selectedLists={lists.map((l) => l.id)} frozen={c.status !== 'draft'} defaults={{ providerKey: s.activeProvider, fromName: prov?.fromName ?? '', fromEmail: prov?.fromEmail ?? '', replyTo: prov?.replyTo ?? '', dailyLimit: s.sending.dailyLimit }} />
          </ActionForm>
        ) : (
          <p className="text-sm text-muted">Campagne non modifiable dans son état actuel.</p>
        )}
      </Card>
    </>
  );
}
