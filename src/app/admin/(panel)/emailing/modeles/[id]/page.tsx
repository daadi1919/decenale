import Link from 'next/link';
import { notFound } from 'next/navigation';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { mailContacts, mailTemplateVersions } from '@/lib/db/schema';
import { getMailSettings, quoteUrl, requireMail } from '@/lib/emailing/server';
import { getTemplate, listCustomFields } from '@/lib/emailing/queries';
import { editorContext } from '@/lib/emailing/editor-context';
import { renderMessage, SAMPLE_CONTACT } from '@/lib/emailing/engine/render';
import { parseEmailList } from '@/lib/emailing/text';
import { deleteTemplateAction, duplicateTemplateAction, restoreTemplateVersionAction, saveTemplateAction, sendTemplateTestAction } from '@/lib/emailing/actions/templates';
import { PROVIDERS } from '@/lib/emailing/providers/registry';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Card, Empty, PageHeader } from '@/components/admin/ui';
import { TemplateEditor } from '@/components/admin/emailing/TemplateEditor';
import { CampaignStatus, fmtDate } from '@/components/admin/emailing/ui';

export default async function TemplatePage(props: PageProps<'/admin/emailing/modeles/[id]'>) {
  await requireMail('mail:templates');
  const { id } = await props.params;
  const sp = await props.searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [data, s, custom] = await Promise.all([getTemplate(id), getMailSettings(), listCustomFields()]);
  if (!data) notFound();
  const { t, versions, usedBy } = data;
  const ctx = editorContext(s, custom);

  // Aperçu de la version enregistrée avec un contact réel (recherche par e-mail) ou fictif.
  const q = typeof sp.contact === 'string' ? sp.contact.trim().toLowerCase().slice(0, 254) : '';
  const [real] = q ? await db.select().from(mailContacts).where(eq(mailContacts.emailNormalized, q)) : [];
  const [current] = t.currentVersion ? await db.select().from(mailTemplateVersions).where(and(eq(mailTemplateVersions.templateId, id), eq(mailTemplateVersions.version, t.currentVersion))) : [];
  const preview = current ? renderMessage({ version: current, contact: real ?? SAMPLE_CONTACT, customDefs: custom, settings: s, unsubscribeUrl: '#desinscription', quoteUrl: quoteUrl(s) }) : null;
  const testRecipients = parseEmailList(s.general.testRecipients);

  return (
    <>
      <PageHeader
        title={t.name}
        description={`Version ${t.currentVersion} · modifié le ${fmtDate(t.updatedAt)}`}
        back={{ href: '/admin/emailing/modeles', label: 'Modèles' }}
        actions={
          <div className="flex flex-wrap gap-2">
            <RunButton action={duplicateTemplateAction.bind(null, t.id)}>Dupliquer</RunButton>
            <DangerButton action={deleteTemplateAction.bind(null, t.id)} />
          </div>
        }
      />
      <Card className="mb-6">
        <ActionForm action={saveTemplateAction.bind(null, t.id)}>
          <TemplateEditor defaults={{ name: t.name, description: t.description, subject: t.subject, html: t.html, text: t.text, status: t.status }} {...ctx} />
        </ActionForm>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Aperçu avec un contact réel">
          <form className="mb-3 flex flex-wrap items-end gap-2">
            <label className="grid text-xs font-semibold text-muted">
              Adresse e-mail d’un contact
              <input name="contact" type="email" defaultValue={q} className="field-input mt-1 min-h-10 w-72 py-2 text-sm" />
            </label>
            <button className="btn-secondary btn-sm" type="submit">Afficher</button>
          </form>
          {q && !real && <p className="mb-2 text-sm text-err">Contact introuvable : aperçu avec le contact fictif.</p>}
          {!preview ? (
            <Empty>Enregistrez le modèle pour obtenir un aperçu.</Empty>
          ) : preview.ok ? (
            <>
              <p className="mb-2 text-sm"><span className="text-muted">Objet : </span><strong>{preview.subject}</strong></p>
              <iframe title="Aperçu avec contact" sandbox="" srcDoc={preview.html} className="h-[480px] w-full rounded-lg border border-line bg-white" />
            </>
          ) : (
            <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Cet e-mail ne serait pas envoyé à ce contact : variables sans valeur ({preview.missing.join(', ')}).
            </p>
          )}
        </Card>

        <div className="grid content-start gap-6">
          <Card title="Envoi de test">
            {testRecipients.length === 0 ? (
              <p className="text-sm text-muted">Aucune adresse de test autorisée : renseignez-les dans <Link className="link" href="/admin/emailing/configuration">Configuration</Link>.</p>
            ) : (
              <ActionForm action={sendTemplateTestAction.bind(null, t.id)} inlineSubmit submitLabel="Envoyer le test" className="grid gap-3 text-sm">
                <label className="grid text-xs font-semibold text-muted">
                  Destinataire autorisé
                  <select name="to" className="field-input mt-1 min-h-10 py-2 text-sm">
                    {testRecipients.map((e) => (
                      <option key={e}>{e}</option>
                    ))}
                  </select>
                </label>
                <label className="grid text-xs font-semibold text-muted">
                  Fournisseur
                  <select name="provider" defaultValue={s.activeProvider} className="field-input mt-1 min-h-10 py-2 text-sm">
                    {PROVIDERS.map((p) => (
                      <option key={p.key} value={p.key}>{p.label}</option>
                    ))}
                  </select>
                </label>
                <p className="text-xs text-muted">L’envoi de test utilise la dernière version enregistrée et le contact fictif ; il consomme le quota du jour et apparaît dans l’historique.</p>
              </ActionForm>
            )}
          </Card>

          <Card title="Versions">
            <ul className="grid gap-2 text-sm">
              {versions.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-2">
                  <strong>v{v.version}</strong>
                  <span className="text-muted">{fmtDate(v.createdAt)}{v.author ? ` · ${v.author}` : ''}</span>
                  <span className="truncate">{v.subject}</span>
                  {v.version !== t.currentVersion && <RunButton action={restoreTemplateVersionAction.bind(null, t.id, v.version)} className="text-xs text-brand underline">Restaurer</RunButton>}
                </li>
              ))}
            </ul>
          </Card>

          <Card title="Campagnes utilisant ce modèle">
            {usedBy.length === 0 ? (
              <Empty>Aucune campagne lancée.</Empty>
            ) : (
              <ul className="grid gap-2 text-sm">
                {usedBy.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-2">
                    <Link className="link" href={`/admin/emailing/campagnes/${c.id}`}>{c.name}</Link>
                    <CampaignStatus status={c.status} />
                    <span className="text-xs text-muted">v{versions.find((v) => v.id === c.versionId)?.version ?? '?'}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
