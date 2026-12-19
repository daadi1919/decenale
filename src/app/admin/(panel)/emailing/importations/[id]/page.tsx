import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { requireMail } from '@/lib/emailing/server';
import { getImport, listCustomFields, listListsLite } from '@/lib/emailing/queries';
import { checkImport, type ImportReport } from '@/lib/emailing/engine/imports';
import { CONSENT_STATUSES, CONTACT_FIELDS, contactFieldLabel } from '@/lib/emailing/config';
import { cancelImportAction, runImportAction, setImportMappingAction, setImportStructureAction } from '@/lib/emailing/actions/imports';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { Card, PageHeader, Table, td } from '@/components/admin/ui';
import { nf, Stat } from '@/components/admin/emailing/ui';

const PREVIEW_FIELDS = ['email', 'civility', 'lastName', 'firstName', 'companyName', 'phone', 'siret', 'postalCode', 'city', 'department'] as const;

function Report({ r }: { r: ImportReport }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Lignes analysées" value={nf(r.analysed)} />
        <Stat label="Contacts ajoutés" value={nf(r.added)} />
        <Stat label="Contacts mis à jour" value={nf(r.updated)} />
        <Stat label="Doublons" value={nf(r.duplicates + r.duplicatesInFile)} hint={`${nf(r.duplicatesInFile)} dans le fichier`} />
        <Stat label="E-mails invalides" value={nf(r.invalid)} />
        <Stat label="Sans e-mail" value={nf(r.withoutEmail)} />
        <Stat label="Exclus" value={nf(r.excluded)} hint="Désinscrits, rejetés ou en liste d’exclusion" />
        <Stat label="Erreurs" value={nf(r.errors)} />
        <Stat label="Ajoutés à la liste" value={nf(r.addedToList)} />
      </div>
      {r.issues.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold text-navy">Détail des lignes écartées ({nf(r.issues.length)})</summary>
          <Table head={['Ligne', 'Motif', 'Valeur']}>
            {r.issues.slice(0, 500).map((i, k) => (
              <tr key={k}>
                <td className={td}>{i.line}</td>
                <td className={td}>{i.reason}</td>
                <td className={`${td} font-mono text-xs`}>{i.value ?? ''}</td>
              </tr>
            ))}
          </Table>
        </details>
      )}
    </>
  );
}

export default async function ImportWizardPage(props: PageProps<'/admin/emailing/importations/[id]'>) {
  await requireMail('mail:contacts');
  const { id } = await props.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const imp = await getImport(id);
  if (!imp) notFound();

  if (imp.status !== 'draft' || !imp.raw) {
    return (
      <>
        <PageHeader title={`Import « ${imp.filename} »`} description={imp.status === 'done' ? 'Importation terminée. Aucun e-mail n’a été envoyé. Les données brutes du fichier ont été effacées.' : 'Importation en cours…'} back={{ href: '/admin/emailing/importations', label: 'Importations' }} />
        {imp.report ? <Report r={imp.report as unknown as ImportReport} /> : null}
      </>
    );
  }

  const sheet = imp.sheet ?? imp.sheets[0]!;
  const rows = imp.raw[sheet] ?? [];
  const headerRow = imp.headerRow;
  const width = Math.min(200, Math.max(...rows.slice(0, 50).map((r) => r.length), 0));
  const headers = Array.from({ length: width }, (_, i) => (headerRow >= 0 ? rows[headerRow]?.[i] : '') || `Colonne ${i + 1}`);
  const sample = rows.slice(headerRow + 1, headerRow + 4);
  const [custom, lists, check] = await Promise.all([listCustomFields(), listListsLite(), checkImport(db, rows, headerRow, imp.mapping)]);
  const mappedEmail = Object.values(imp.mapping).includes('email');
  const fieldOptions = [...CONTACT_FIELDS.map((f) => ({ value: f.key, label: f.label })), ...custom.map((c) => ({ value: `custom:${c.key}`, label: `${c.label} (personnalisé)` }))];
  const invalidRows = check.rows.filter((r) => r.emailState === 'invalid').slice(0, 20);

  return (
    <>
      <PageHeader
        title={`Import « ${imp.filename} »`}
        description={`Format ${imp.format.toUpperCase()}${imp.encoding ? ` · encodage ${imp.encoding}` : ''}${imp.delimiter ? ` · séparateur « ${imp.delimiter === '\t' ? 'tabulation' : imp.delimiter} »` : ''} · ${nf(rows.length)} lignes dans la feuille`}
        back={{ href: '/admin/emailing/importations', label: 'Importations' }}
        actions={<DangerButton action={cancelImportAction.bind(null, imp.id)} label="Abandonner l’import" confirmLabel="Confirmer l’abandon" />}
      />
      <div className="grid gap-6">
        <Card title="Étapes 2 et 3 — Feuille et ligne d’en-têtes">
          <ActionForm action={setImportStructureAction.bind(null, imp.id)} inlineSubmit submitLabel="Appliquer" className="flex flex-wrap items-end gap-3 text-sm">
            {imp.sheets.length > 1 && (
              <label className="grid text-xs font-semibold text-muted">
                Feuille
                <select name="sheet" defaultValue={sheet} className="field-input mt-1 min-h-10 py-2 text-sm">
                  {imp.sheets.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="grid text-xs font-semibold text-muted">
              En-têtes
              <select name="headerMode" defaultValue={headerRow < 0 ? 'none' : 'manual'} className="field-input mt-1 min-h-10 py-2 text-sm">
                <option value="manual">Ligne indiquée</option>
                <option value="auto">Détection automatique</option>
                <option value="none">Pas de ligne d’en-têtes</option>
              </select>
            </label>
            <label className="grid text-xs font-semibold text-muted">
              N° de la ligne d’en-têtes
              <input name="headerRow" type="number" min={1} defaultValue={headerRow + 1 || 1} className="field-input mt-1 min-h-10 w-24 py-2 text-sm" />
            </label>
            <p className="basis-full text-xs text-muted">Ligne d’en-têtes actuelle : {headerRow < 0 ? 'aucune' : `ligne ${headerRow + 1}`}. Changer de feuille relance la détection et la correspondance automatiques.</p>
          </ActionForm>
        </Card>

        <Card title="Étapes 4 et 5 — Correspondance des colonnes">
          <ActionForm action={setImportMappingAction.bind(null, imp.id)} submitLabel="Enregistrer la correspondance">
            <p className="mb-3 text-sm text-muted">La correspondance automatique s’appuie sur les noms de colonnes et sur les valeurs. Corrigez-la si besoin ; « Ignorer » écarte la colonne.</p>
            <Table head={['Colonne du fichier', 'Exemples', 'Champ du contact']}>
              {headers.map((h, i) => (
                <tr key={i}>
                  <td className={`${td} font-semibold`}>{h}</td>
                  <td className={`${td} max-w-xs truncate text-xs text-muted`}>{sample.map((r) => r[i]).filter(Boolean).join(' · ') || '—'}</td>
                  <td className={td}>
                    <select name={`col_${i}`} defaultValue={imp.mapping[String(i)] ?? ''} className="field-input min-h-9 py-1 text-sm" aria-label={`Champ pour ${h}`}>
                      <option value="">Ignorer</option>
                      {fieldOptions.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </Table>
          </ActionForm>
        </Card>

        <Card title="Étape 6 — Prévisualisation">
          {check.rows.length === 0 ? (
            <p className="text-sm text-muted">Aucune ligne de données.</p>
          ) : (
            <Table head={['Ligne', ...PREVIEW_FIELDS.map((f) => contactFieldLabel(f))]}>
              {check.rows.slice(0, 10).map((r) => (
                <tr key={r.line}>
                  <td className={`${td} text-xs text-muted`}>{r.line}</td>
                  {PREVIEW_FIELDS.map((f) => (
                    <td key={f} className={`${td} text-xs ${f === 'email' && r.emailState === 'invalid' ? 'text-err' : ''}`}>{String(r.draft[f] ?? '') || '—'}</td>
                  ))}
                </tr>
              ))}
            </Table>
          )}
        </Card>

        <Card title="Étapes 7 et 8 — Contrôle des adresses et des doublons">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
            <Stat label="Lignes" value={nf(check.analysed)} />
            <Stat label="E-mails valides" value={nf(check.valid)} />
            <Stat label="E-mails invalides" value={nf(check.invalid)} />
            <Stat label="Sans e-mail" value={nf(check.missing)} />
            <Stat label="Doublons (fichier)" value={nf(check.duplicatesInFile)} />
            <Stat label="Déjà en base" value={nf(check.existing)} hint={`${nf(check.excluded)} exclus (jamais réactivés)`} />
          </div>
          {invalidRows.length > 0 && (
            <ul className="mt-3 text-xs text-err">
              {invalidRows.map((r) => (
                <li key={r.line}>Ligne {r.line} : « {r.draft.email} »</li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Étapes 9 et 10 — Liste de destination et validation">
          {!mappedEmail ? (
            <p className="text-sm text-err">Associez d’abord une colonne à l’adresse e-mail.</p>
          ) : (
            <ActionForm action={runImportAction.bind(null, imp.id)} submitLabel="Importer les contacts" className="grid gap-4 md:grid-cols-2">
              <label className="field-label">
                Doublons (même adresse e-mail)
                <select name="duplicateMode" defaultValue="fill" className="field-input">
                  <option value="ignore">Ignorer la ligne</option>
                  <option value="fill">Compléter les champs vides</option>
                  <option value="update">Mettre à jour la fiche existante</option>
                </select>
              </label>
              <label className="field-label">
                Ajouter à une liste existante
                <select name="listId" defaultValue="" className="field-input">
                  <option value="">Aucune</option>
                  {lists
                    .filter((l) => l.kind === 'manual')
                    .map((l) => (
                      <option key={l.id} value={l.id}>{l.name}</option>
                    ))}
                </select>
              </label>
              <label className="field-label">
                … ou créer une nouvelle liste
                <input name="newList" className="field-input" placeholder="Nom de la nouvelle liste" />
              </label>
              <label className="field-label">
                Source
                <input name="source" className="field-input" defaultValue={`Import ${imp.filename}`} />
              </label>
              <label className="field-label">
                Base d’envoi par défaut (si le fichier ne la précise pas)
                <select name="consentStatus" defaultValue="unknown" className="field-input">
                  {CONSENT_STATUSES.filter((s) => s.value !== 'refused').map((s) => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </select>
              </label>
              <label className="field-label">
                Date de collecte
                <input name="collectedAt" type="date" className="field-input" />
              </label>
              <label className="field-label md:col-span-2">
                Justificatif du consentement (obligatoire si « Consentement explicite »)
                <input name="consentProof" className="field-input" placeholder="Ex. : formulaire du site, case cochée, 01/12/2026" />
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="includeWithoutEmail" /> Importer aussi les lignes sans adresse e-mail (non utilisables en campagne)
              </label>
              <label className="flex items-center gap-2 text-sm font-semibold md:col-span-2">
                <input type="checkbox" name="confirm" required /> J’ai vérifié la correspondance et je confirme l’importation. Les contacts désinscrits ou exclus ne seront pas réactivés ; aucun e-mail ne sera envoyé.
              </label>
            </ActionForm>
          )}
        </Card>
      </div>
    </>
  );
}
