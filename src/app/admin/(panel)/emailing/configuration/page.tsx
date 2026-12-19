import { getCurrentUser } from '@/lib/auth/session';
import { ROLE_LABELS } from '@/lib/auth/permissions';
import { getMailSettings, requireMail } from '@/lib/emailing/server';
import { listCustomFields, listProviders } from '@/lib/emailing/queries';
import { canManageSecrets, CONTACT_FIELDS, MAIL_PERMISSIONS, SYSTEM_VARIABLES, WEEKDAYS } from '@/lib/emailing/config';
import { masterKeyConfigured } from '@/lib/emailing/crypto';
import { PROVIDERS } from '@/lib/emailing/providers/registry';
import { siteUrl } from '@/lib/seo/site-url';
import {
  deleteCustomFieldAction,
  deleteProviderSecretAction,
  saveCustomFieldAction,
  saveMailSettingsAction,
  saveProviderAction,
  setProviderActiveAction,
  setupSimulationAction,
  testProviderAction,
} from '@/lib/emailing/actions/settings';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Badge, Card, PageHeader } from '@/components/admin/ui';
import { fmtDate } from '@/components/admin/emailing/ui';

const ROLES = ['editor', 'sales'] as const;

export default async function MailSettingsPage() {
  await requireMail('mail:settings');
  const user = (await getCurrentUser())!;
  const isAdmin = canManageSecrets(user.role);
  const [s, providers, custom] = await Promise.all([getMailSettings(), listProviders(), listCustomFields()]);
  const keyOk = masterKeyConfigured();
  const base = (s.general.siteUrl || siteUrl('/')).replace(/\/$/, '');
  const variables = [...CONTACT_FIELDS.filter((f) => f.variable).map((f) => ({ key: f.variable!, label: f.label })), ...SYSTEM_VARIABLES.filter((v) => v.key !== 'lien_desinscription').map((v) => ({ key: v.key, label: v.label }))];

  return (
    <>
      <PageHeader title="Configuration de l’emailing" description="Fournisseur d’envoi, quotas, plage horaire, informations légales et droits. Les clés sont chiffrées (AES-256-GCM) et ne sont jamais réaffichées." />
      {!keyOk && (
        <div role="alert" className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          La variable d’environnement <code>EMAILING_ENCRYPTION_KEY</code> n’est pas définie côté serveur : aucune clé API ne peut être enregistrée. Générez-la avec <code>openssl rand -base64 32</code> et ajoutez-la aux variables d’environnement (Vercel : Settings → Environment Variables), jamais dans le dépôt.
        </div>
      )}

      <div className="grid gap-6">
        <Card title="Activation du module">
          <ActionForm key={`${s.enabled}-${s.activeProvider}`} action={saveMailSettingsAction} inlineSubmit submitLabel="Enregistrer" className="flex flex-wrap items-end gap-4 text-sm">
            <input type="hidden" name="section" value="module" />
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" name="enabled" defaultChecked={s.enabled} /> Module activé (sans cela, aucun e-mail ne part)
            </label>
            <label className="grid text-xs font-semibold text-muted">
              Fournisseur par défaut
              <select name="activeProvider" defaultValue={s.activeProvider} className="field-input mt-1 min-h-10 py-2 text-sm">
                {PROVIDERS.map((p) => (
                  <option key={p.key} value={p.key}>{p.label}</option>
                ))}
              </select>
            </label>
          </ActionForm>
        </Card>

        <div className="grid gap-6 xl:grid-cols-2">
          {PROVIDERS.map((info) => {
            const p = providers.find((x) => x.key === info.key);
            return (
              <Card
                key={info.key}
                title={
                  <span className="flex items-center gap-2">
                    {info.label}
                    {p?.active ? <Badge tone="bg-emerald-100 text-emerald-800">Actif</Badge> : <Badge>Inactif</Badge>}
                  </span>
                }
              >
                {info.key === 'simulation' ? (
                  <>
                    <p className="mb-3 text-sm text-muted">Fournisseur fictif : les messages sont marqués acceptés sans être envoyés. Utile pour essayer une campagne de bout en bout.</p>
                    {p?.active ? (
                      isAdmin && <RunButton action={setProviderActiveAction.bind(null, 'simulation', false)}>Désactiver</RunButton>
                    ) : (
                      <RunButton action={setupSimulationAction} className="btn btn-sm">Activer la simulation</RunButton>
                    )}
                  </>
                ) : (
                  <>
                    <dl className="mb-4 grid gap-1 text-sm">
                      <div><dt className="inline text-muted">Clé API : </dt><dd className="inline font-mono">{p?.hasKey ? p.apiKeyHint : 'non définie'}</dd></div>
                      <div><dt className="inline text-muted">Secret de webhook : </dt><dd className="inline">{p?.hasWebhookSecret ? 'défini' : 'non défini'}</dd></div>
                      <div><dt className="inline text-muted">Dernier test : </dt><dd className="inline">{p?.lastTestAt ? `${fmtDate(p.lastTestAt)} — ${p.lastTestOk ? 'réussi' : 'échec'} : ${p.lastTestMessage}` : 'jamais'}</dd></div>
                      <div><dt className="inline text-muted">URL du webhook à déclarer : </dt><dd className="inline break-all font-mono text-xs">{base}/api/emailing/webhooks/resend</dd></div>
                    </dl>
                    <p className="mb-3 rounded-xl bg-sky/50 px-3 py-2 text-xs text-navy">Resend interdit l’envoi de prospection à des contacts n’ayant pas donné leur accord (listes achetées, collectées ou extraites). Seuls les contacts avec consentement explicite justifié sont envoyés par ce fournisseur.</p>
                    <ActionForm action={saveProviderAction.bind(null, info.key)} submitLabel="Enregistrer" className="grid gap-3 md:grid-cols-2">
                      {isAdmin && (
                        <>
                          <label className="field-label">
                            {p?.hasKey ? 'Remplacer la clé API' : 'Clé API'}
                            <input name="apiKey" type="password" autoComplete="off" placeholder="re_…" className="field-input" disabled={!keyOk} />
                          </label>
                          <label className="field-label">
                            {p?.hasWebhookSecret ? 'Remplacer le secret de webhook' : 'Secret de webhook'}
                            <input name="webhookSecret" type="password" autoComplete="off" placeholder="whsec_…" className="field-input" disabled={!keyOk} />
                          </label>
                        </>
                      )}
                      <label className="field-label">
                        Domaine d’envoi vérifié
                        <input name="domain" defaultValue={p?.domain ?? ''} placeholder="mail.exemple.fr" className="field-input" />
                      </label>
                      <label className="field-label">
                        Nom de l’expéditeur
                        <input name="fromName" defaultValue={p?.fromName ?? ''} className="field-input" />
                      </label>
                      <label className="field-label">
                        Adresse d’expédition
                        <input name="fromEmail" type="email" defaultValue={p?.fromEmail ?? ''} className="field-input" />
                      </label>
                      <label className="field-label">
                        Adresse de réponse
                        <input name="replyTo" type="email" defaultValue={p?.replyTo ?? ''} className="field-input" />
                      </label>
                      <label className="field-label">
                        Plafond quotidien du forfait (0 = aucun)
                        <input name="planDailyCap" type="number" min={0} defaultValue={p?.planDailyCap ?? 100} className="field-input" />
                      </label>
                      <label className="field-label">
                        Plafond mensuel du forfait
                        <input name="planMonthlyCap" type="number" min={0} defaultValue={p?.planMonthlyCap ?? 3000} className="field-input" />
                      </label>
                    </ActionForm>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {p?.hasKey && <RunButton action={testProviderAction.bind(null, info.key)}>Tester la connexion</RunButton>}
                      {isAdmin && p?.hasKey && (p.active ? <RunButton action={setProviderActiveAction.bind(null, info.key, false)}>Désactiver</RunButton> : <RunButton action={setProviderActiveAction.bind(null, info.key, true)} className="btn btn-sm">Activer</RunButton>)}
                      {isAdmin && p?.hasKey && <DangerButton action={deleteProviderSecretAction.bind(null, info.key, 'api_key')} label="Supprimer la clé" />}
                      {isAdmin && p?.hasWebhookSecret && <DangerButton action={deleteProviderSecretAction.bind(null, info.key, 'webhook_secret')} label="Supprimer le secret" />}
                    </div>
                    {!isAdmin && <p className="mt-2 text-xs text-muted">Seul un administrateur peut définir, remplacer ou supprimer les clés.</p>}
                  </>
                )}
              </Card>
            );
          })}
        </div>

        <Card title="Paramètres d’envoi">
          <ActionForm action={saveMailSettingsAction} submitLabel="Enregistrer" className="grid gap-4 md:grid-cols-4">
            <input type="hidden" name="section" value="sending" />
            <label className="field-label">
              Limite quotidienne globale
              <input name="dailyLimit" type="number" min={0} defaultValue={s.sending.dailyLimit} className="field-input" />
            </label>
            <label className="field-label">
              Limite mensuelle (0 = illimitée)
              <input name="monthlyLimit" type="number" min={0} defaultValue={s.sending.monthlyLimit} className="field-input" />
            </label>
            <label className="field-label">
              Envois réservés aux autres usages / jour
              <input name="reservedForOtherSends" type="number" min={0} defaultValue={s.sending.reservedForOtherSends} className="field-input" />
            </label>
            <label className="field-label">
              Fuseau horaire métier
              <input name="timezone" defaultValue={s.sending.timezone} className="field-input" />
            </label>
            <label className="field-label">
              Début de plage
              <input name="start" type="time" defaultValue={s.sending.start} className="field-input" />
            </label>
            <label className="field-label">
              Fin de plage
              <input name="end" type="time" defaultValue={s.sending.end} className="field-input" />
            </label>
            <label className="field-label">
              Tentatives maximum
              <input name="maxAttempts" type="number" min={1} max={10} defaultValue={s.sending.maxAttempts} className="field-input" />
            </label>
            <label className="field-label">
              Délai entre tentatives (min)
              <input name="retryMinutes" type="number" min={1} defaultValue={s.sending.retryMinutes} className="field-input" />
            </label>
            <label className="field-label">
              Jours minimum entre deux e-mails à un contact
              <input name="minDaysBetween" type="number" min={0} defaultValue={s.sending.minDaysBetween} className="field-input" />
            </label>
            <div className="md:col-span-3">
              <span className="field-label">Jours d’envoi</span>
              <div className="mt-1 flex flex-wrap gap-3 text-sm">
                {WEEKDAYS.map((d) => (
                  <label key={d.value} className="flex items-center gap-1.5">
                    <input type="checkbox" name="days" value={d.value} defaultChecked={s.sending.days.includes(d.value)} /> {d.label}
                  </label>
                ))}
              </div>
            </div>
            <div className="grid gap-1 text-sm md:col-span-4">
              <label className="flex items-center gap-2"><input type="checkbox" name="spread" defaultChecked={s.sending.spread} /> Répartir les envois sur la plage horaire (plutôt que tout envoyer au début)</label>
              <label className="flex items-center gap-2"><input type="checkbox" name="trackOpens" defaultChecked={s.sending.trackOpens} /> Enregistrer les ouvertures (à activer aussi chez le fournisseur ; désactivé par défaut)</label>
              <label className="flex items-center gap-2"><input type="checkbox" name="trackClicks" defaultChecked={s.sending.trackClicks} /> Enregistrer les clics (désactivé par défaut)</label>
            </div>
            <p className="text-xs text-muted md:col-span-4">La limite quotidienne et les envois réservés ne peuvent pas dépasser le plafond du fournisseur. Les envois de test comptent dans le quota. Le jour métier suit le fuseau ci-dessus ; les quotas du fournisseur suivent son propre fuseau (UTC pour Resend).</p>
          </ActionForm>
        </Card>

        <Card title="Paramètres généraux">
          <ActionForm action={saveMailSettingsAction} submitLabel="Enregistrer" className="grid gap-4 md:grid-cols-2">
            <input type="hidden" name="section" value="general" />
            <label className="field-label">
              Nom de l’entreprise expéditrice (obligatoire)
              <input name="companyName" defaultValue={s.general.companyName} className="field-input" />
            </label>
            <label className="field-label">
              Adresse légale (obligatoire, affichée dans chaque e-mail)
              <input name="legalAddress" defaultValue={s.general.legalAddress} className="field-input" />
            </label>
            <label className="field-label">
              Coordonnées de contact
              <input name="companyContact" defaultValue={s.general.companyContact} className="field-input" />
            </label>
            <label className="field-label">
              Adresses autorisées pour les tests (séparées par des virgules)
              <input name="testRecipients" defaultValue={s.general.testRecipients} className="field-input" />
            </label>
            <label className="field-label">
              URL du site (https)
              <input name="siteUrl" defaultValue={s.general.siteUrl} placeholder={siteUrl('/')} className="field-input" />
            </label>
            <label className="field-label">
              URL de la demande de devis ({'{{lien_devis}}'})
              <input name="quoteUrl" defaultValue={s.general.quoteUrl} className="field-input" />
            </label>
            <label className="field-label">
              Base de l’URL de désinscription (par défaut : site + /desinscription)
              <input name="unsubscribeUrl" defaultValue={s.general.unsubscribeUrl} className="field-input" />
            </label>
            <label className="field-label md:row-span-2">
              Signature ({'{{signature}}'})
              <textarea name="signature" defaultValue={s.general.signature} className="field-input min-h-28" />
            </label>
            <details className="rounded-xl border border-line p-3 md:col-span-2">
              <summary className="cursor-pointer text-sm font-semibold text-navy">Valeurs de remplacement par variable</summary>
              <p className="mt-2 text-xs text-muted">Utilisées quand un contact n’a pas de valeur (ex. « nom » → « Madame, Monsieur »). Sans valeur ni remplacement, l’e-mail n’est pas envoyé.</p>
              <div className="mt-3 grid gap-2 md:grid-cols-3">
                {variables.map((v) => (
                  <label key={v.key} className="grid text-xs font-semibold text-muted">
                    {`{{${v.key}}}`} — {v.label}
                    <input name={`fb_${v.key}`} defaultValue={s.general.fallbacks[v.key] ?? ''} className="field-input mt-1 min-h-9 py-1 text-sm" />
                  </label>
                ))}
              </div>
            </details>
          </ActionForm>
        </Card>

        <Card title="Champs personnalisés des contacts">
          <ul className="grid gap-2">
            {custom.map((f) => (
              <li key={f.id} className="flex flex-wrap items-end gap-2">
                <ActionForm action={saveCustomFieldAction.bind(null, f.id)} inlineSubmit submitLabel="Enregistrer" className="flex flex-wrap items-end gap-2 text-sm">
                  <code className="self-center text-xs">{`{{${f.key}}}`}</code>
                  <input name="label" defaultValue={f.label} className="field-input w-44" aria-label="Libellé" />
                  <select name="type" defaultValue={f.type} className="field-input w-28" aria-label="Type">
                    <option value="text">Texte</option>
                    <option value="number">Nombre</option>
                    <option value="date">Date</option>
                    <option value="url">URL</option>
                  </select>
                  <input name="fallback" defaultValue={f.fallback} placeholder="Valeur de remplacement" className="field-input w-48" aria-label="Valeur de remplacement" />
                  <input name="position" type="number" defaultValue={f.position} className="field-input w-20" aria-label="Position" />
                  <label className="flex items-center gap-1 self-center"><input type="checkbox" name="active" defaultChecked={f.active} /> Actif</label>
                </ActionForm>
                <DangerButton action={deleteCustomFieldAction.bind(null, f.id)} />
              </li>
            ))}
          </ul>
          <ActionForm action={saveCustomFieldAction.bind(null, null)} resetOnSuccess inlineSubmit submitLabel="Ajouter" className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4 text-sm">
            <input name="label" required placeholder="Libellé (ex. Effectif)" className="field-input w-48" aria-label="Libellé" />
            <input name="key" placeholder="clé (facultatif)" className="field-input w-36" aria-label="Clé" />
            <select name="type" className="field-input w-28" aria-label="Type">
              <option value="text">Texte</option>
              <option value="number">Nombre</option>
              <option value="date">Date</option>
              <option value="url">URL</option>
            </select>
            <input name="fallback" placeholder="Valeur de remplacement" className="field-input w-48" aria-label="Valeur de remplacement" />
          </ActionForm>
        </Card>

        {user.role === 'admin' && (
          <Card title="Droits par rôle">
            <ActionForm action={saveMailSettingsAction} submitLabel="Enregistrer les droits" className="grid gap-4 md:grid-cols-2">
              <input type="hidden" name="section" value="roles" />
              {ROLES.map((role) => (
                <fieldset key={role} className="rounded-xl border border-line p-3">
                  <legend className="px-1 text-sm font-bold text-navy">{ROLE_LABELS[role]}</legend>
                  {MAIL_PERMISSIONS.map((p) => (
                    <label key={p.value} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name={`perm_${role}`} value={p.value} defaultChecked={s.rolePermissions[role]?.includes(p.value)} /> {p.label}
                    </label>
                  ))}
                </fieldset>
              ))}
              <p className="text-xs text-muted md:col-span-2">Les administrateurs ont tous les droits. Les clés API restent réservées aux administrateurs.</p>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
