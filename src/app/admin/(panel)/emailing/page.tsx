import Link from 'next/link';
import { getMailSettings, hasMail, requireMail } from '@/lib/emailing/server';
import { dashboard } from '@/lib/emailing/queries';
import { masterKeyConfigured } from '@/lib/emailing/crypto';
import { runNowAction } from '@/lib/emailing/actions/campaigns';
import { RunButton } from '@/components/admin/veille/parts';
import { Card, Empty, PageHeader } from '@/components/admin/ui';
import { CampaignStatus, fmtDate, nf, Progress, Stat } from '@/components/admin/emailing/ui';

export default async function EmailingDashboard() {
  const user = await requireMail('mail:read');
  const s = await getMailSettings();
  const [d, canSend] = await Promise.all([dashboard(s), hasMail(user, 'mail:send')]);
  const warnings: string[] = [];
  if (!s.enabled) warnings.push('Le module est désactivé : aucun e-mail ne part tant qu’il n’est pas activé dans la configuration.');
  if (!d.providerActive) warnings.push(`Le fournisseur « ${s.activeProvider} » n’est pas actif.`);
  if (!masterKeyConfigured()) warnings.push('EMAILING_ENCRYPTION_KEY n’est pas configurée : impossible d’enregistrer une clé API.');
  if (!s.general.companyName || !s.general.legalAddress) warnings.push('Nom et adresse légale de l’entreprise manquants (obligatoires dans chaque e-mail).');
  const limitReached = d.today.business >= d.today.limit;

  return (
    <>
      <PageHeader
        title="Emailing & Prospection"
        description="Suivi des quotas, des campagnes et des erreurs. Les envois partent uniquement par la file d’attente, dans le respect des quotas et de la plage horaire."
        actions={canSend && s.enabled ? <RunButton action={runNowAction}>Lancer un traitement maintenant</RunButton> : undefined}
      />
      {warnings.length > 0 && (
        <div role="alert" className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <ul className="list-disc pl-5">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card title="Quota du jour">
          <Progress value={d.today.business} max={d.today.limit} label="e-mails aujourd’hui" detail={limitReached ? 'Limite atteinte — reprise demain' : `${nf(Math.max(0, d.today.limit - d.today.business))} restants`} tone={limitReached ? 'bg-amber-500' : 'bg-brand'} />
          {d.today.providerCap > 0 && <p className="mt-3 text-xs text-muted">Compteur du fournisseur (jour {d.keys.providerDay.split(':').pop()}, fuseau du fournisseur) : {nf(d.today.providerUsed)} / {nf(d.today.providerCap)}, envois de test et autres usages inclus.</p>}
        </Card>
        <Card title="Quota du mois">
          {d.month.cap > 0 ? <Progress value={d.month.used} max={d.month.cap} label="e-mails ce mois-ci" tone={d.month.used >= d.month.cap ? 'bg-err' : 'bg-brand'} /> : <p className="text-sm text-muted">Pas de plafond mensuel configuré ({nf(d.month.used)} envoyés).</p>}
        </Card>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Stat label="Acceptés aujourd’hui" value={nf(d.today.accepted)} />
        <Stat label="Acceptés ce mois" value={nf(d.month.accepted)} />
        <Stat label="Distribués ce mois" value={nf(d.month.delivered)} hint="Selon les webhooks" />
        <Stat label="Rejets ce mois" value={nf(d.month.bounced)} />
        <Stat label="Plaintes ce mois" value={nf(d.month.complained)} hint={d.month.accepted ? `${((d.month.complained / d.month.accepted) * 100).toFixed(2)} % (seuil Resend : 0,08 %)` : undefined} />
        <Stat label="En attente" value={nf(d.pendingTotal)} />
        <Stat label="Contacts" value={nf(d.contacts.total)} hint={`${nf(d.contacts.sendable)} avec consentement explicite`} />
        <Stat label="Exclusions" value={nf(d.contacts.suppressed)} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[2fr_1fr]">
        <Card title="Campagnes en cours" actions={<Link href="/admin/emailing/campagnes" className="link text-sm">Toutes les campagnes</Link>}>
          {d.campaigns.length === 0 ? (
            <Empty>Aucune campagne en cours.</Empty>
          ) : (
            <ul className="grid gap-5">
              {d.campaigns.map(({ c, st, estimatedEnd, nextResume }) => (
                <li key={c.id}>
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <Link href={`/admin/emailing/campagnes/${c.id}`} className="font-bold text-navy hover:underline">{c.name}</Link>
                    <CampaignStatus status={c.status} />
                    {c.pauseReason && c.status !== 'active' && <span className="text-xs text-muted">{c.pauseReason === 'manual' ? 'Pause manuelle' : c.pauseReason}</span>}
                  </div>
                  <Progress
                    value={st.processed}
                    max={st.total}
                    label="e-mails traités"
                    detail={[nextResume ? `Prochaine reprise : ${fmtDate(nextResume)}` : '', estimatedEnd ? `Fin estimée : ${fmtDate(estimatedEnd, false)}` : ''].filter(Boolean).join(' · ')}
                  />
                  <p className="mt-1 text-xs text-muted">
                    {nf(st.accepted)} acceptés · {nf(st.delivered)} distribués · {nf(st.failed)} échecs · {nf(st.bounced)} rejets · {nf(st.uncertain)} à vérifier · {nf(st.pending)} en attente
                  </p>
                  {c.lastError && <p className="mt-1 text-xs text-err">{c.lastError}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Erreurs à traiter">
          <ul className="grid gap-2 text-sm">
            <li>
              <Link href="/admin/emailing/historique?status=uncertain" className="link">{nf(d.todo.uncertain)} message(s) à l’acceptation incertaine</Link>
              <div className="text-xs text-muted">Jamais renvoyés automatiquement : à vérifier chez le fournisseur.</div>
            </li>
            <li>
              <Link href="/admin/emailing/historique?status=failed" className="link">{nf(d.todo.failedRecent)} échec(s) sur 7 jours</Link>
            </li>
            <li>
              <Link href="/admin/emailing/campagnes" className="link">{nf(d.todo.campaignsInError)} campagne(s) en erreur</Link>
            </li>
          </ul>
          {d.todo.errors.length > 0 && (
            <>
              <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted">Erreurs les plus fréquentes</h3>
              <ul className="mt-2 grid gap-1 text-xs">
                {d.todo.errors.map((e) => (
                  <li key={e.error ?? 'none'}>
                    <strong>{nf(e.n)}×</strong> {e.error ?? 'Sans détail'}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>
    </>
  );
}
