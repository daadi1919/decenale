import { notFound } from 'next/navigation';
import { asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { claimClientStatuses, ecLogs, partnerFieldMappings, partnerProducts, partners, partnerStatusMappings, partnerSyncStates, partnerTransmissions, questionnaires } from '@/lib/db/schema';
import { hasEc, requireEc, siteBaseUrl } from '@/lib/espace-client/server';
import { AUTH_TYPES, CREDENTIAL_FIELDS, envConfigSchema, integrationSchema, OPERATIONS, OUTPUT_FIELDS, TEMPLATE_VARIABLES } from '@/lib/espace-client/connectors/types';
import { CONNECTORS, getConnector, parseSync, parseWebhook, readCredentials } from '@/lib/espace-client/connectors/registry';
import { MAPPING_SOURCES, MAPPING_TYPES, DATE_FORMATS } from '@/lib/espace-client/connectors/mapping';
import {
  addFieldMapping,
  addStatusMapping,
  deleteFieldMapping,
  deleteStatusMapping,
  saveCredentials,
  saveEnvironment,
  saveOperation,
  savePartner,
  saveProduct,
  saveSync,
  saveWebhook,
  setPartnerActive,
  syncPartnerNow,
  testPartnerConnection,
} from '@/lib/espace-client/actions/admin-partners';
import { ActionForm } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Badge, Card, PageHeader, Table, td } from '@/components/admin/ui';
import { dateFr } from '@/components/admin/espace-client/parts';

const kv = (list: { name: string; value: string }[]) => list.map((h) => `${h.name}: ${h.value}`).join('\n');
const pairs = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${k}=${v}`).join('\n');

function EnvForm({ partnerId, env, config }: { partnerId: string; env: 'sandbox' | 'production'; config: ReturnType<typeof envConfigSchema.parse> }) {
  return (
    <ActionForm action={saveEnvironment} submitLabel="Enregistrer">
      <input type="hidden" name="partnerId" value={partnerId} />
      <input type="hidden" name="env" value={env} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="field-label">Adresse de base de l’API</span>
          <input name="baseUrl" defaultValue={config.baseUrl} placeholder="https://…" className="field-input font-mono" />
        </label>
        <label className="block">
          <span className="field-label">Authentification</span>
          <select name="authType" defaultValue={config.auth.type} className="field-input">
            {AUTH_TYPES.map((a) => (
              <option key={a.value} value={a.value}>{a.label}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="field-label">Nom de l’en-tête (clé d’API)</span>
          <input name="headerName" defaultValue={config.auth.headerName} className="field-input font-mono" />
        </label>
        <label className="block">
          <span className="field-label">Paramètre d’URL (clé d’API)</span>
          <input name="queryName" defaultValue={config.auth.queryName} className="field-input font-mono" />
        </label>
        <label className="block">
          <span className="field-label">URL du jeton (OAuth)</span>
          <input name="tokenUrl" defaultValue={config.auth.tokenUrl} className="field-input font-mono" />
        </label>
        <label className="block">
          <span className="field-label">Scope (OAuth)</span>
          <input name="scope" defaultValue={config.auth.scope} className="field-input font-mono" />
        </label>
        <label className="block">
          <span className="field-label">Audience (OAuth)</span>
          <input name="audience" defaultValue={config.auth.audience} className="field-input font-mono" />
        </label>
        <label className="block sm:col-span-2">
          <span className="field-label">En-têtes non secrets (une ligne « Nom: valeur »)</span>
          <textarea name="headers" rows={2} defaultValue={kv(config.headers)} className="field-input font-mono text-sm" />
        </label>
      </div>
    </ActionForm>
  );
}

function CredentialsForm({ partnerId, scope, stored }: { partnerId: string; scope: 'sandbox' | 'production' | 'webhook'; stored: Record<string, string> }) {
  const fields = scope === 'webhook' ? [{ key: 'secret', label: 'Secret du webhook' }] : CREDENTIAL_FIELDS;
  return (
    <ActionForm action={saveCredentials} submitLabel="Enregistrer les identifiants">
      <input type="hidden" name="partnerId" value={partnerId} />
      <input type="hidden" name="scope" value={scope} />
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) => (
          <div key={f.key}>
            <label className="block">
              <span className="field-label">
                {f.label} {stored[f.key] ? <Badge tone="bg-emerald-100 text-emerald-800">enregistré</Badge> : <Badge>vide</Badge>}
              </span>
              <input name={f.key} type="password" autoComplete="new-password" placeholder={stored[f.key] ? '•••••• (laisser vide pour conserver)' : ''} className="field-input" />
            </label>
            {stored[f.key] && (
              <label className="mt-1 flex items-center gap-1 text-xs">
                <input type="checkbox" name={`clear_${f.key}`} /> effacer
              </label>
            )}
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted">Chiffrés en base (AES-256-GCM) ; jamais réaffichés ni envoyés au navigateur.</p>
    </ActionForm>
  );
}

export default async function PartnerPage({ params }: PageProps<'/admin/espace-client/partenaires/[id]'>) {
  const user = await requireEc('ec:partners');
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [p] = await db.select().from(partners).where(eq(partners.id, id));
  if (!p) notFound();
  const [products, statusMaps, fieldMaps, statuses, qList, logs, transmissions, syncStates, canTransmit] = await Promise.all([
    db.select().from(partnerProducts).where(eq(partnerProducts.partnerId, id)).orderBy(asc(partnerProducts.name)),
    db.select().from(partnerStatusMappings).where(eq(partnerStatusMappings.partnerId, id)).orderBy(asc(partnerStatusMappings.externalCode)),
    db.select().from(partnerFieldMappings).where(eq(partnerFieldMappings.partnerId, id)).orderBy(asc(partnerFieldMappings.operation), asc(partnerFieldMappings.position)),
    db.select().from(claimClientStatuses).orderBy(asc(claimClientStatuses.position)),
    db.select({ id: questionnaires.id, name: questionnaires.name }).from(questionnaires).orderBy(asc(questionnaires.name)),
    db.select().from(ecLogs).where(eq(ecLogs.partnerId, id)).orderBy(desc(ecLogs.createdAt)).limit(30),
    db.select().from(partnerTransmissions).where(eq(partnerTransmissions.partnerId, id)).orderBy(desc(partnerTransmissions.createdAt)).limit(20),
    db.select().from(partnerSyncStates).where(eq(partnerSyncStates.partnerId, id)),
    hasEc(user, 'ec:transmit'),
  ]);
  const connector = getConnector(p.connector);
  const creds = readCredentials(p.credentials);
  const ops = integrationSchema.parse(p.integration ?? {}).operations;
  const webhook = parseWebhook(p);
  const sync = parseSync(p);
  const test = p.lastTestResult as { ok?: boolean; error?: string; status?: number; environment?: string } | null;
  const statusLabel = (sid: string | null) => statuses.find((s) => s.id === sid)?.label ?? '—';

  return (
    <>
      <PageHeader
        title={p.name}
        back={{ href: '/admin/espace-client/partenaires', label: 'Partenaires et API' }}
        description={
          <>
            {connector.label} · {p.environment === 'production' ? <Badge tone="bg-red-100 text-red-800">Production</Badge> : <Badge>Test (sandbox)</Badge>} ·{' '}
            {p.active ? <Badge tone="bg-emerald-100 text-emerald-800">Actif</Badge> : <Badge>Inactif</Badge>}
          </>
        }
        actions={
          <>
            {p.connector !== 'manual' && <RunButton action={testPartnerConnection.bind(null, p.id)}>Tester la connexion</RunButton>}
            {p.active ? <RunButton action={setPartnerActive.bind(null, p.id, false)}>Désactiver</RunButton> : <RunButton action={setPartnerActive.bind(null, p.id, true)}>Activer</RunButton>}
          </>
        }
      />
      {connector.pending && <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{connector.pending}</p>}
      {p.lastTestAt && (
        <p className={`mb-4 rounded-xl p-3 text-sm ${test?.ok ? 'bg-emerald-50 text-ok' : 'bg-red-50 text-err'}`}>
          Dernier test ({test?.environment ?? p.environment}) le {dateFr(p.lastTestAt)} : {test?.ok ? `réussi (HTTP ${test.status ?? '—'})` : `échec — ${test?.error ?? ''}`}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Fiche">
          <ActionForm action={savePartner}>
            <input type="hidden" name="id" value={p.id} />
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="field-label">Nom</span>
                <input name="name" required defaultValue={p.name} className="field-input" />
              </label>
              <label className="block">
                <span className="field-label">Identifiant technique</span>
                <input name="slug" defaultValue={p.slug ?? ''} className="field-input font-mono" />
              </label>
              <label className="block">
                <span className="field-label">Connecteur</span>
                <select name="connector" defaultValue={p.connector} className="field-input">
                  {CONNECTORS.map((c) => (
                    <option key={c.key} value={c.key}>{c.label}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="field-label">Environnement utilisé</span>
                <select name="environment" defaultValue={p.environment} className="field-input">
                  <option value="sandbox">Test (sandbox)</option>
                  <option value="production">Production</option>
                </select>
              </label>
              <label className="block sm:col-span-2">
                <span className="field-label">Notes (documentation, contacts, points en attente)</span>
                <textarea name="notes" rows={3} defaultValue={p.notes} className="field-input" />
              </label>
            </div>
          </ActionForm>
          <p className="mt-2 text-xs text-muted">{connector.description}</p>
        </Card>

        <Card title="Synchronisation">
          <ActionForm action={saveSync} submitLabel="Enregistrer">
            <input type="hidden" name="partnerId" value={p.id} />
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="field-label">Sinistres ouverts : toutes les … minutes</span>
                <input name="claimsEveryMinutes" type="number" min={0} defaultValue={sync.claimsEveryMinutes || ''} placeholder="0 = manuelle" className="field-input" />
              </label>
              <label className="block">
                <span className="field-label">Contrats : toutes les … minutes</span>
                <input name="contractsEveryMinutes" type="number" min={0} defaultValue={sync.contractsEveryMinutes || ''} placeholder="0 = manuelle" className="field-input" />
              </label>
            </div>
            <p className="mt-2 text-xs text-muted">Aucune fréquence par défaut : vide ou 0 = synchronisation manuelle uniquement. Minimum 15 minutes.</p>
          </ActionForm>
          <ul className="mt-3 text-xs text-muted">
            {syncStates.map((s) => (
              <li key={s.scope}>
                {s.scope === 'claims' ? 'Sinistres' : 'Contrats'} : dernier passage {dateFr(s.lastRunAt)}, prochain {dateFr(s.nextRunAt)}
                {s.lastError ? ` · erreur : ${s.lastError}` : ''}
              </li>
            ))}
          </ul>
          {canTransmit && (
            <div className="mt-3 flex flex-wrap gap-2">
              <RunButton action={syncPartnerNow.bind(null, p.id, 'claims')}>Synchroniser les sinistres</RunButton>
              <RunButton action={syncPartnerNow.bind(null, p.id, 'contracts')}>Synchroniser les contrats</RunButton>
            </div>
          )}
        </Card>
      </div>

      {connector.configurable && (
        <>
          <h2 className="mt-8 mb-3 text-lg font-extrabold">Environnements</h2>
          <div className="grid gap-6 lg:grid-cols-2">
            {(['sandbox', 'production'] as const).map((env) => (
              <Card key={env} title={env === 'production' ? 'Production' : 'Test (sandbox)'}>
                <EnvForm partnerId={p.id} env={env} config={envConfigSchema.parse(env === 'production' ? p.productionConfig : p.sandboxConfig)} />
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm font-semibold">Identifiants {env === 'production' ? 'de production' : 'de test'}</summary>
                  <div className="mt-2">
                    <CredentialsForm partnerId={p.id} scope={env} stored={creds[env] ?? {}} />
                  </div>
                </details>
              </Card>
            ))}
          </div>

          <h2 className="mt-8 mb-3 text-lg font-extrabold">Opérations</h2>
          <p className="mb-3 text-sm text-muted">
            N’activez que les opérations documentées par le partenaire. Variables utilisables dans les chemins et paramètres :{' '}
            {TEMPLATE_VARIABLES.map((v) => (
              <code key={v} className="mr-1">{`{${v}}`}</code>
            ))}
          </p>
          <div className="space-y-3">
            {OPERATIONS.map((op) => {
              const cfg = ops[op.key];
              return (
                <details key={op.key} className="rounded-2xl border border-line bg-white p-4">
                  <summary className="cursor-pointer font-semibold">
                    {op.label} {cfg?.enabled ? <Badge tone="bg-emerald-100 text-emerald-800">{cfg.method} {cfg.path}</Badge> : <Badge>non configurée</Badge>}
                  </summary>
                  <ActionForm action={saveOperation} submitLabel="Enregistrer l’opération" className="mt-3">
                    <input type="hidden" name="partnerId" value={p.id} />
                    <input type="hidden" name="op" value={op.key} />
                    <div className="grid gap-3 sm:grid-cols-4">
                      <label className="flex items-center gap-2 text-sm sm:col-span-4">
                        <input type="checkbox" name="enabled" defaultChecked={cfg?.enabled ?? false} /> Opération disponible chez le partenaire
                      </label>
                      <label className="block">
                        <span className="field-label">Méthode</span>
                        <select name="method" defaultValue={cfg?.method ?? 'GET'} className="field-input">
                          {['GET', 'POST', 'PUT', 'PATCH'].map((m) => (
                            <option key={m}>{m}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block sm:col-span-3">
                        <span className="field-label">Chemin</span>
                        <input name="path" defaultValue={cfg?.path ?? ''} placeholder="/…" className="field-input font-mono" />
                      </label>
                      <label className="block">
                        <span className="field-label">Corps</span>
                        <select name="bodyMode" defaultValue={cfg?.bodyMode ?? 'none'} className="field-input">
                          <option value="none">Aucun</option>
                          <option value="json">JSON (correspondances)</option>
                          <option value="multipart">Multipart (fichier)</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="field-label">Champ du fichier</span>
                        <input name="fileField" defaultValue={cfg?.fileField ?? ''} className="field-input font-mono" />
                      </label>
                      <label className="block">
                        <span className="field-label">En-tête d’idempotence</span>
                        <input name="idempotencyHeader" defaultValue={cfg?.idempotencyHeader ?? ''} className="field-input font-mono" />
                      </label>
                      <label className="block">
                        <span className="field-label">Codes HTTP de succès</span>
                        <input name="successStatuses" defaultValue={cfg?.successStatuses.join(', ') ?? ''} placeholder="vide = 2xx" className="field-input" />
                      </label>
                      <label className="block sm:col-span-2">
                        <span className="field-label">Paramètres d’URL (« nom: valeur »)</span>
                        <textarea name="query" rows={2} defaultValue={cfg ? kv(cfg.query) : ''} className="field-input font-mono text-sm" />
                      </label>
                      <label className="block sm:col-span-2">
                        <span className="field-label">Chemin de la liste dans la réponse</span>
                        <input name="listPath" defaultValue={cfg?.listPath ?? ''} placeholder="ex. data.items" className="field-input font-mono" />
                      </label>
                      {OUTPUT_FIELDS[op.key].length > 0 && (
                        <label className="block sm:col-span-4">
                          <span className="field-label">Champs lus dans la réponse (« champ=chemin ») — disponibles : {OUTPUT_FIELDS[op.key].join(', ')}</span>
                          <textarea name="fields" rows={3} defaultValue={cfg ? pairs(cfg.fields) : ''} className="field-input font-mono text-sm" />
                        </label>
                      )}
                      {op.key === 'list_contracts' && (
                        <>
                          <label className="block sm:col-span-2">
                            <span className="field-label">Chemin des garanties</span>
                            <input name="guaranteesPath" defaultValue={cfg?.guaranteesPath ?? ''} className="field-input font-mono" />
                          </label>
                          <label className="block sm:col-span-2">
                            <span className="field-label">Champs d’une garantie (label=…, ceiling=…, deductible=…)</span>
                            <textarea name="guaranteeFields" rows={3} defaultValue={cfg ? pairs(cfg.guaranteeFields) : ''} className="field-input font-mono text-sm" />
                          </label>
                        </>
                      )}
                      {op.key === 'list_contract_documents' && (
                        <label className="block sm:col-span-4">
                          <span className="field-label">Valeurs de « kind » désignant une attestation (séparées par des virgules)</span>
                          <input name="attestationValues" defaultValue={cfg?.attestationValues.join(', ') ?? ''} className="field-input" />
                        </label>
                      )}
                    </div>
                  </ActionForm>
                </details>
              );
            })}
          </div>

          <h2 className="mt-8 mb-3 text-lg font-extrabold">Correspondances de champs (envois)</h2>
          <Table head={['Opération', 'Questionnaire', 'Source', 'Champ API', 'Type', 'Obligatoire', '']}>
            {fieldMaps.map((m) => (
              <tr key={m.id}>
                <td className={td}>{m.operation}</td>
                <td className={td}>{qList.find((q) => q.id === m.questionnaireId)?.name ?? 'tous'}</td>
                <td className={td}>
                  {m.source} : <code>{m.sourceField}</code>
                </td>
                <td className={td}>
                  <code>{m.apiField}</code>
                </td>
                <td className={td}>
                  {m.dataType}
                  {m.format ? ` (${m.format})` : ''}
                  {(m.transform as { kind?: string }).kind && (m.transform as { kind?: string }).kind !== 'none' ? ` · ${(m.transform as { kind?: string }).kind}` : ''}
                </td>
                <td className={td}>{m.required ? 'oui' : 'non'}</td>
                <td className={td}>
                  <RunButton action={deleteFieldMapping.bind(null, m.id)} className="text-xs text-err underline">Retirer</RunButton>
                </td>
              </tr>
            ))}
            {!fieldMaps.length && (
              <tr>
                <td className={td} colSpan={7}>Aucune correspondance : aucune donnée ne peut être envoyée au partenaire.</td>
              </tr>
            )}
          </Table>
          <Card title="Ajouter une correspondance" className="mt-4">
            <ActionForm action={addFieldMapping} submitLabel="Ajouter" resetOnSuccess>
              <input type="hidden" name="partnerId" value={p.id} />
              <div className="grid gap-3 sm:grid-cols-4">
                <label className="block">
                  <span className="field-label">Opération</span>
                  <select name="operation" className="field-input">
                    <option value="submit_claim">Déclaration</option>
                    <option value="upload_claim_file">Envoi de fichier</option>
                    <option value="send_claim_message">Envoi de message</option>
                  </select>
                </label>
                <label className="block">
                  <span className="field-label">Questionnaire</span>
                  <select name="questionnaireId" className="field-input" defaultValue="">
                    <option value="">Tous</option>
                    {qList.map((q) => (
                      <option key={q.id} value={q.id}>{q.name}</option>
                    ))}
                  </select>
                </label>
                <label className="block sm:col-span-2">
                  <span className="field-label">Source</span>
                  <select name="source" className="field-input">
                    {MAPPING_SOURCES.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="field-label">Champ source</span>
                  <input name="sourceField" required className="field-input font-mono" />
                </label>
                <label className="block">
                  <span className="field-label">Champ de l’API (chemin)</span>
                  <input name="apiField" required placeholder="ex. claim.date" className="field-input font-mono" />
                </label>
                <label className="block">
                  <span className="field-label">Type</span>
                  <select name="dataType" className="field-input">
                    {MAPPING_TYPES.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="field-label">Format de date</span>
                  <select name="format" className="field-input" defaultValue="">
                    <option value="">—</option>
                    {DATE_FORMATS.map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="field-label">Transformation</span>
                  <select name="transform" className="field-input">
                    <option value="none">Aucune</option>
                    <option value="trim">Espaces retirés</option>
                    <option value="upper">Majuscules</option>
                    <option value="lower">Minuscules</option>
                    <option value="map">Table de valeurs</option>
                    <option value="join">Liste jointe</option>
                  </select>
                </label>
                <label className="block sm:col-span-2">
                  <span className="field-label">Table de valeurs (« interne=partenaire », une par ligne)</span>
                  <textarea name="transformMap" rows={2} className="field-input font-mono text-sm" />
                </label>
                <label className="block">
                  <span className="field-label">Séparateur (liste)</span>
                  <input name="separator" defaultValue=", " className="field-input" />
                </label>
                <label className="block">
                  <span className="field-label">Ordre</span>
                  <input name="position" type="number" defaultValue={0} className="field-input" />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="required" /> Obligatoire (bloque l’envoi si absent)
                </label>
              </div>
            </ActionForm>
          </Card>

          <h2 className="mt-8 mb-3 text-lg font-extrabold">Webhook</h2>
          <Card>
            <p className="mb-3 text-sm">
              Adresse à communiquer au partenaire :{' '}
              <code className="break-all">{p.slug ? `${siteBaseUrl()}/api/partenaires/${p.slug}/webhook` : 'renseignez d’abord un identifiant technique'}</code>
            </p>
            <ActionForm action={saveWebhook} submitLabel="Enregistrer">
              <input type="hidden" name="partnerId" value={p.id} />
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input type="checkbox" name="enabled" defaultChecked={webhook.enabled} /> Accepter les notifications du partenaire
                </label>
                <label className="block">
                  <span className="field-label">Vérification</span>
                  <select name="verification" defaultValue={webhook.verification} className="field-input">
                    <option value="header_secret">Secret partagé dans un en-tête</option>
                    <option value="hmac_sha256">Signature HMAC-SHA256 du corps</option>
                  </select>
                </label>
                <label className="block">
                  <span className="field-label">En-tête</span>
                  <input name="headerName" defaultValue={webhook.headerName} className="field-input font-mono" />
                </label>
                <label className="block">
                  <span className="field-label">Préfixe de signature</span>
                  <input name="signaturePrefix" defaultValue={webhook.signaturePrefix} placeholder="ex. sha256=" className="field-input font-mono" />
                </label>
                <label className="block">
                  <span className="field-label">Chemin de l’identifiant du sinistre</span>
                  <input name="claimIdPath" defaultValue={webhook.claimIdPath} placeholder="ex. data.claim_id" className="field-input font-mono" />
                </label>
              </div>
              <p className="mt-2 text-xs text-muted">Une notification reçue déclenche une synchronisation du sinistre : son contenu n’est jamais appliqué tel quel.</p>
            </ActionForm>
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-semibold">Secret du webhook</summary>
              <div className="mt-2">
                <CredentialsForm partnerId={p.id} scope="webhook" stored={creds.webhook ?? {}} />
              </div>
            </details>
          </Card>
        </>
      )}

      <h2 className="mt-8 mb-3 text-lg font-extrabold">Produits</h2>
      <Table head={['Produit', 'Code', 'Identifiant', 'Type de contrat', 'Assureur', 'État']}>
        {products.map((x) => (
          <tr key={x.id}>
            <td className={td}>{x.name}</td>
            <td className={td}>{x.code ?? '—'}</td>
            <td className={td}>{x.externalId ?? '—'}</td>
            <td className={td}>{x.contractType ?? '—'}</td>
            <td className={td}>{x.insurerName ?? '—'}</td>
            <td className={td}>{x.active ? 'Actif' : 'Inactif'}</td>
          </tr>
        ))}
        {!products.length && (
          <tr>
            <td className={td} colSpan={6}>Aucun produit.</td>
          </tr>
        )}
      </Table>
      <Card title="Ajouter un produit" className="mt-4">
        <ActionForm action={saveProduct} submitLabel="Ajouter" resetOnSuccess>
          <input type="hidden" name="partnerId" value={p.id} />
          <div className="grid gap-3 sm:grid-cols-3">
            {(
              [
                ['name', 'Nom'],
                ['code', 'Code'],
                ['externalId', 'Identifiant chez le partenaire'],
                ['contractType', 'Type de contrat'],
                ['insurerName', 'Assureur'],
              ] as const
            ).map(([n, l]) => (
              <label key={n} className="block">
                <span className="field-label">{l}</span>
                <input name={n} required={n === 'name'} className="field-input" />
              </label>
            ))}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="active" defaultChecked /> Actif
            </label>
          </div>
        </ActionForm>
      </Card>

      <h2 className="mt-8 mb-3 text-lg font-extrabold">Correspondances de statuts</h2>
      <p className="mb-3 text-sm text-muted">Le statut du partenaire est toujours conservé tel quel ; la correspondance détermine seulement le statut présenté au client.</p>
      <Table head={['Code partenaire', 'Libellé partenaire', 'Statut client', 'Clôture', '']}>
        {statusMaps.map((m) => (
          <tr key={m.id}>
            <td className={td}>
              <code>{m.externalCode}</code>
            </td>
            <td className={td}>{m.externalLabel ?? '—'}</td>
            <td className={td}>{statusLabel(m.clientStatusId)}</td>
            <td className={td}>{m.isClosed ? 'oui' : 'non'}</td>
            <td className={td}>
              <RunButton action={deleteStatusMapping.bind(null, m.id)} className="text-xs text-err underline">Retirer</RunButton>
            </td>
          </tr>
        ))}
        {!statusMaps.length && (
          <tr>
            <td className={td} colSpan={5}>Aucune correspondance.</td>
          </tr>
        )}
      </Table>
      <Card title="Ajouter une correspondance de statut" className="mt-4">
        <ActionForm action={addStatusMapping} submitLabel="Ajouter" inlineSubmit resetOnSuccess className="grid gap-2 sm:grid-cols-5">
          <input type="hidden" name="partnerId" value={p.id} />
          <input name="externalCode" required placeholder="Code" className="field-input font-mono" aria-label="Code partenaire" />
          <input name="externalLabel" placeholder="Libellé" className="field-input" aria-label="Libellé partenaire" />
          <select name="clientStatusId" className="field-input" aria-label="Statut client" defaultValue="">
            <option value="">— aucun —</option>
            {statuses.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="isClosed" /> Clôture le dossier
          </label>
        </ActionForm>
      </Card>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Card title="Derniers appels">
          <ul className="space-y-1 text-sm">
            {transmissions.map((t) => (
              <li key={t.id}>
                {dateFr(t.createdAt)} · {t.operation} · {t.status}
                {t.responseStatus ? ` · HTTP ${t.responseStatus}` : ''}
                {t.error && <span className="block text-xs text-err">{t.error}</span>}
              </li>
            ))}
            {!transmissions.length && <li className="text-muted">Aucun appel.</li>}
          </ul>
        </Card>
        <Card title="Journal">
          <ul className="space-y-1 text-sm">
            {logs.map((l) => (
              <li key={l.id} className={l.level === 'error' ? 'text-err' : l.level === 'warning' ? 'text-amber-800' : ''}>
                {dateFr(l.createdAt)} · {l.message}
              </li>
            ))}
            {!logs.length && <li className="text-muted">Aucune entrée.</li>}
          </ul>
        </Card>
      </div>
    </>
  );
}
