'use server';
/**
 * Gestionnaire multi-partenaires : chaque partenaire est créé, configuré et testé depuis le
 * back-office. Aucun partenaire, endpoint ni capacité n'existe par défaut. Les identifiants
 * sont chiffrés en base et ne sont jamais renvoyés au navigateur.
 */
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  chatKnowledge,
  chatScenarios,
  claimClientStatuses,
  claims,
  contracts,
  leads,
  partnerExternalRefs,
  partnerFieldMappings,
  partnerProducts,
  partners,
  partnerStatusMappings,
  partnerTransmissions,
} from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { AUTH_TYPES, CREDENTIAL_FIELDS, envConfigSchema, integrationSchema, OPERATION_KEYS, operationConfigSchema, syncSchema, webhookSchema, type OperationKey } from '../connectors/types';
import { CONNECTORS, getConnector, partnerRuntime, readCredentials, writeCredentials } from '../connectors/registry';
import { MAPPING_SOURCES, MAPPING_TYPES } from '../connectors/mapping';
import { callPartner, enqueueJob, loadPartner, supportsOp } from '../processing';
import { ecLog } from '../server';
import { bool, done, fail, guard, isUuid, processAfterResponse, refresh, slugify, str } from './admin-common';

const page = (id: string) => `/admin/espace-client/partenaires/${id}`;

function kvLines(text: string) {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 30)
    .map((l) => {
      const i = l.indexOf(':');
      return i < 0 ? null : { name: l.slice(0, i).trim(), value: l.slice(i + 1).trim() };
    })
    .filter((x): x is { name: string; value: string } => !!x && !!x.name);
}

function mapLines(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of text.split(/\r?\n/)) {
    const i = l.indexOf('=');
    if (i < 0) continue;
    const k = l.slice(0, i).trim();
    const v = l.slice(i + 1).trim();
    if (k && v) out[k.slice(0, 100)] = v.slice(0, 200);
  }
  return out;
}

/** Refuse les URL non HTTPS (hors environnement de développement local). */
function checkUrl(u: string): string | null {
  if (!u) return null;
  try {
    const url = new URL(u);
    if (url.protocol === 'https:') return null;
    if (url.protocol === 'http:' && process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(url.hostname)) return null;
    return 'L’adresse doit commencer par https://.';
  } catch {
    return 'Adresse invalide.';
  }
}

async function loadOr(id: string) {
  if (!isUuid(id)) return null;
  const [p] = await db.select().from(partners).where(eq(partners.id, id));
  return p ?? null;
}

/* ───────────── Fiche partenaire ───────────── */

export async function savePartner(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  const id = str(fd, 'id');
  const name = str(fd, 'name').slice(0, 200);
  if (name.length < 2) return fail('Nom du partenaire requis.');
  const slug = slugify(str(fd, 'slug') || name);
  if (!slug) return fail('Identifiant technique invalide.');
  const connector = str(fd, 'connector');
  if (!CONNECTORS.some((c) => c.key === connector)) return fail('Connecteur inconnu.');
  const environment = str(fd, 'environment') === 'production' ? 'production' : 'sandbox';
  const [dup] = await db.select({ id: partners.id }).from(partners).where(eq(partners.slug, slug));
  if (dup && dup.id !== id) return fail('Cet identifiant technique est déjà utilisé.');
  const values = { name, slug, connector, environment, notes: str(fd, 'notes').slice(0, 5000) };
  if (id) {
    const p = await loadOr(id);
    if (!p) return fail('Partenaire inconnu.');
    await db.update(partners).set({ ...values, updatedAt: new Date() }).where(eq(partners.id, id));
    if (p.environment !== environment) await ecLog('warning', 'partenaire', `Environnement de « ${name} » : ${p.environment} → ${environment} (par ${g.user.email})`, { partnerId: id });
    refresh(page(id), '/admin/espace-client/partenaires');
    return done('Partenaire enregistré.');
  }
  // Créé inactif : il ne sera utilisé qu'après configuration et activation explicites.
  const [row] = await db.insert(partners).values({ ...values, active: false }).returning({ id: partners.id });
  await ecLog('info', 'partenaire', `Partenaire « ${name} » créé par ${g.user.email}`, { partnerId: row!.id });
  refresh('/admin/espace-client/partenaires');
  return done('Partenaire créé (inactif).', row!.id);
}

export async function setPartnerActive(id: string, active: boolean): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  const p = await loadOr(id);
  if (!p) return fail('Partenaire inconnu.');
  await db.update(partners).set({ active: Boolean(active), updatedAt: new Date() }).where(eq(partners.id, p.id));
  await ecLog('info', 'partenaire', `Partenaire « ${p.name} » ${active ? 'activé' : 'désactivé'} par ${g.user.email}`, { partnerId: p.id });
  refresh(page(p.id), '/admin/espace-client/partenaires');
  return done(active ? 'Partenaire activé.' : 'Partenaire désactivé : aucune transmission ni synchronisation automatique.');
}

/**
 * Supprime uniquement une configuration partenaire inutilisée.
 * Les partenaires rattachés à des données métier restent désactivables, mais leur historique
 * ne doit pas être détaché silencieusement par une suppression.
 */
export async function deletePartner(id: string): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  const p = await loadOr(id);
  if (!p) return fail('Partenaire inconnu.');
  if (p.active) return fail('Désactivez le partenaire avant de le supprimer.');

  const references = await Promise.all([
    db.select({ id: leads.id }).from(leads).where(eq(leads.partnerId, p.id)).limit(1),
    db.select({ id: contracts.id }).from(contracts).where(eq(contracts.partnerId, p.id)).limit(1),
    db.select({ id: claims.id }).from(claims).where(eq(claims.partnerId, p.id)).limit(1),
    db.select({ id: partnerExternalRefs.id }).from(partnerExternalRefs).where(eq(partnerExternalRefs.partnerId, p.id)).limit(1),
    db.select({ id: partnerTransmissions.id }).from(partnerTransmissions).where(eq(partnerTransmissions.partnerId, p.id)).limit(1),
    db.select({ id: chatKnowledge.id }).from(chatKnowledge).where(eq(chatKnowledge.partnerId, p.id)).limit(1),
    db.select({ id: chatScenarios.id }).from(chatScenarios).where(eq(chatScenarios.partnerId, p.id)).limit(1),
  ]);
  const labels = ['demandes', 'contrats', 'sinistres', 'références client/entreprise', 'transmissions', 'connaissances d’assistance', 'scénarios d’assistance'];
  const usedBy = references.flatMap((rows, i) => (rows.length ? [labels[i]!] : []));
  if (usedBy.length) {
    return fail(`Ce partenaire est utilisé par : ${usedBy.join(', ')}. Désactivez-le pour préserver l’historique.`);
  }

  await ecLog('warning', 'partenaire', `Partenaire « ${p.name} » supprimé par ${g.user.email}`);
  await db.delete(partners).where(eq(partners.id, p.id));
  refresh('/admin/espace-client/partenaires');
  return done('Partenaire supprimé.');
}

/* ───────────── Environnements, identifiants, opérations ───────────── */

export async function saveEnvironment(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  const p = await loadOr(str(fd, 'partnerId'));
  if (!p) return fail('Partenaire inconnu.');
  const env = str(fd, 'env') === 'production' ? 'production' : 'sandbox';
  const baseUrl = str(fd, 'baseUrl').replace(/\/+$/, '');
  const urlError = checkUrl(baseUrl) ?? checkUrl(str(fd, 'tokenUrl'));
  if (urlError) return fail(urlError);
  const authType = str(fd, 'authType');
  if (!AUTH_TYPES.some((a) => a.value === authType)) return fail('Authentification inconnue.');
  const headers = kvLines(str(fd, 'headers'));
  if (headers.some((h) => /^(authorization|cookie)$/i.test(h.name))) return fail('Les en-têtes secrets se saisissent dans les identifiants chiffrés, pas ici.');
  const config = envConfigSchema.parse({
    baseUrl,
    auth: { type: authType, headerName: str(fd, 'headerName'), queryName: str(fd, 'queryName'), tokenUrl: str(fd, 'tokenUrl'), scope: str(fd, 'scope'), audience: str(fd, 'audience') },
    headers,
  });
  await db
    .update(partners)
    .set(env === 'production' ? { productionConfig: config as unknown as Record<string, unknown>, updatedAt: new Date() } : { sandboxConfig: config as unknown as Record<string, unknown>, updatedAt: new Date() })
    .where(eq(partners.id, p.id));
  refresh(page(p.id));
  return done(`Configuration ${env === 'production' ? 'de production' : 'de test (sandbox)'} enregistrée.`);
}

export async function saveCredentials(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  const p = await loadOr(str(fd, 'partnerId'));
  if (!p) return fail('Partenaire inconnu.');
  const scope = str(fd, 'scope') as 'sandbox' | 'production' | 'webhook';
  if (!['sandbox', 'production', 'webhook'].includes(scope)) return fail('Portée invalide.');
  const creds = readCredentials(p.credentials);
  const current = { ...(creds[scope] ?? {}) };
  const fields = scope === 'webhook' ? ['secret'] : CREDENTIAL_FIELDS.map((f) => f.key);
  const changed: string[] = [];
  for (const f of fields) {
    // Champ vide : valeur inchangée ; case « effacer » : suppression.
    if (bool(fd, `clear_${f}`)) {
      if (current[f]) changed.push(`${f} effacé`);
      delete current[f];
      continue;
    }
    const v = String(fd.get(f) ?? '');
    if (v.trim()) {
      current[f] = v.trim().slice(0, 4000);
      changed.push(f);
    }
  }
  creds[scope] = current;
  await db.update(partners).set({ credentials: writeCredentials(creds), updatedAt: new Date() }).where(eq(partners.id, p.id));
  // Le journal ne mentionne que les noms des champs, jamais leurs valeurs.
  if (changed.length) await ecLog('info', 'partenaire', `Identifiants ${scope} de « ${p.name} » modifiés par ${g.user.email} : ${changed.join(', ')}`, { partnerId: p.id });
  refresh(page(p.id));
  return done(changed.length ? 'Identifiants enregistrés (chiffrés).' : 'Aucun changement.');
}

export async function saveOperation(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  const p = await loadOr(str(fd, 'partnerId'));
  if (!p) return fail('Partenaire inconnu.');
  const op = str(fd, 'op') as OperationKey;
  if (!OPERATION_KEYS.includes(op)) return fail('Opération inconnue.');
  const path = str(fd, 'path');
  if (bool(fd, 'enabled') && !path) return fail('Chemin requis pour activer l’opération.');
  if (/^https?:/i.test(path)) return fail('Saisissez un chemin relatif à l’adresse de base (ex. /claims).');
  const cfg = operationConfigSchema.parse({
    enabled: bool(fd, 'enabled'),
    method: str(fd, 'method'),
    path,
    query: kvLines(str(fd, 'query')),
    bodyMode: str(fd, 'bodyMode'),
    fileField: str(fd, 'fileField'),
    idempotencyHeader: str(fd, 'idempotencyHeader'),
    successStatuses: str(fd, 'successStatuses')
      .split(/[\s,;]+/)
      .filter(Boolean)
      .map(Number)
      .filter((n) => Number.isInteger(n)),
    listPath: str(fd, 'listPath'),
    fields: mapLines(str(fd, 'fields')),
    guaranteesPath: str(fd, 'guaranteesPath'),
    guaranteeFields: mapLines(str(fd, 'guaranteeFields')),
    attestationValues: str(fd, 'attestationValues')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  });
  const integration = integrationSchema.parse(p.integration ?? {});
  integration.operations[op] = cfg;
  await db
    .update(partners)
    .set({ integration: { ...(p.integration ?? {}), operations: integration.operations } as Record<string, unknown>, updatedAt: new Date() })
    .where(eq(partners.id, p.id));
  await ecLog('info', 'partenaire', `Opération « ${op} » de « ${p.name} » ${cfg.enabled ? 'configurée' : 'désactivée'} par ${g.user.email}`, { partnerId: p.id });
  refresh(page(p.id));
  return done(cfg.enabled ? 'Opération enregistrée. Testez-la avant de la considérer comme opérationnelle.' : 'Opération enregistrée (désactivée).');
}

export async function saveWebhook(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  const p = await loadOr(str(fd, 'partnerId'));
  if (!p) return fail('Partenaire inconnu.');
  const cfg = webhookSchema.parse({
    enabled: bool(fd, 'enabled'),
    verification: str(fd, 'verification'),
    headerName: str(fd, 'headerName'),
    signaturePrefix: String(fd.get('signaturePrefix') ?? ''),
    claimIdPath: str(fd, 'claimIdPath'),
  });
  if (cfg.enabled) {
    if (!cfg.headerName || !cfg.claimIdPath) return fail('En-tête de vérification et chemin de l’identifiant requis.');
    if (!readCredentials(p.credentials).webhook?.secret) return fail('Enregistrez d’abord le secret du webhook (identifiants).');
  }
  await db.update(partners).set({ webhook: cfg as unknown as Record<string, unknown>, updatedAt: new Date() }).where(eq(partners.id, p.id));
  refresh(page(p.id));
  return done(cfg.enabled ? 'Webhook activé.' : 'Webhook enregistré (désactivé).');
}

export async function saveSync(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  const p = await loadOr(str(fd, 'partnerId'));
  if (!p) return fail('Partenaire inconnu.');
  const cfg = syncSchema.parse({ claimsEveryMinutes: str(fd, 'claimsEveryMinutes') || 0, contractsEveryMinutes: str(fd, 'contractsEveryMinutes') || 0 });
  for (const v of [cfg.claimsEveryMinutes, cfg.contractsEveryMinutes]) if (v > 0 && v < 15) return fail('Fréquence minimale : 15 minutes (passage de la tâche planifiée).');
  await db.update(partners).set({ sync: cfg as unknown as Record<string, unknown>, updatedAt: new Date() }).where(eq(partners.id, p.id));
  refresh(page(p.id));
  return done('Fréquences de synchronisation enregistrées.');
}

/** Test de connexion : appelle l'opération « test » configurée, sans aucune écriture chez le partenaire. */
export async function testPartnerConnection(id: string): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  const p = await loadPartner(isUuid(id) ? id : null);
  if (!p) return fail('Partenaire inconnu.');
  if (!getConnector(p.connector).configurable && p.connector === 'manual') return fail('Partenaire sans API : aucun test possible.');
  if (!getConnector(p.connector).supports(partnerRuntime(p), 'test')) return fail('L’opération « Test de connexion » n’est pas configurée ou pas prise en charge par ce connecteur.');
  const res = await callPartner(p, 'test', { vars: {} }, { allowInactive: true });
  const result = res.ok ? { ok: true, status: res.status ?? null, at: new Date().toISOString(), environment: p.environment } : { ok: false, kind: res.kind, error: res.error, status: res.status ?? null, at: new Date().toISOString(), environment: p.environment };
  await db.update(partners).set({ lastTestAt: new Date(), lastTestResult: result }).where(eq(partners.id, p.id));
  await ecLog(res.ok ? 'info' : 'warning', 'test', `Test de connexion de « ${p.name} » (${p.environment}) : ${res.ok ? 'réussi' : res.error}`, { partnerId: p.id, data: { status: res.status ?? null, by: g.user.email } });
  refresh(page(p.id));
  return res.ok ? done(`Connexion réussie (HTTP ${res.status ?? '—'}).`) : fail(`Échec du test : ${res.error}`);
}

/** Synchronisation manuelle (indépendante des fréquences programmées). */
export async function syncPartnerNow(id: string, scope: 'claims' | 'contracts'): Promise<ActionResult> {
  const g = await guard('ec:transmit');
  if ('error' in g) return g.error;
  const p = await loadOr(id);
  if (!p) return fail('Partenaire inconnu.');
  if (!p.active) return fail('Activez d’abord le partenaire.');
  let n = 0;
  if (scope === 'claims') {
    if (!supportsOp(p, 'get_claim')) return fail('L’opération « consultation d’un sinistre » n’est pas configurée.');
    const open = await db
      .select({ id: claims.id })
      .from(claims)
      .where(and(eq(claims.partnerId, p.id), isNotNull(claims.externalClaimId), isNull(claims.closedAt), eq(claims.declarationState, 'validated')));
    for (const c of open) if (await enqueueJob('sync_claim', { claimId: c.id }, { dedupKey: `sync_claim:${c.id}`, claimId: c.id, partnerId: p.id, createdById: g.user.id })) n++;
  } else {
    if (!supportsOp(p, 'list_contracts')) return fail('L’opération « contrats » n’est pas configurée.');
    if (await enqueueJob('sync_contracts', { partnerId: p.id }, { dedupKey: `sync_contracts:${p.id}`, partnerId: p.id, createdById: g.user.id })) n++;
  }
  if (n) processAfterResponse();
  return done(n ? `${n} tâche(s) de synchronisation programmée(s).` : 'Rien à synchroniser (ou synchronisation déjà programmée).');
}

/* ───────────── Produits ───────────── */

export async function saveProduct(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  const partnerId = str(fd, 'partnerId');
  const id = str(fd, 'id');
  if (!isUuid(partnerId) || (id && !isUuid(id))) return fail('Sélection invalide.');
  const name = str(fd, 'name').slice(0, 200);
  if (!name) return fail('Nom du produit requis.');
  const values = {
    name,
    code: str(fd, 'code').slice(0, 100) || null,
    externalId: str(fd, 'externalId').slice(0, 200) || null,
    contractType: str(fd, 'contractType').slice(0, 100) || null,
    insurerName: str(fd, 'insurerName').slice(0, 200) || null,
    active: bool(fd, 'active'),
  };
  if (id) await db.update(partnerProducts).set({ ...values, updatedAt: new Date() }).where(and(eq(partnerProducts.id, id), eq(partnerProducts.partnerId, partnerId)));
  else await db.insert(partnerProducts).values({ ...values, partnerId });
  refresh(page(partnerId));
  return done(id ? 'Produit enregistré.' : 'Produit ajouté.');
}

/* ───────────── Correspondances de statuts ───────────── */

export async function addStatusMapping(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  const partnerId = str(fd, 'partnerId');
  if (!isUuid(partnerId)) return fail('Partenaire inconnu.');
  const externalCode = str(fd, 'externalCode').slice(0, 200);
  if (!externalCode) return fail('Code du statut chez le partenaire requis.');
  const clientStatusId = str(fd, 'clientStatusId') || null;
  if (clientStatusId && !isUuid(clientStatusId)) return fail('Statut inconnu.');
  await db
    .insert(partnerStatusMappings)
    .values({ partnerId, externalCode, externalLabel: str(fd, 'externalLabel').slice(0, 300) || null, clientStatusId, isClosed: bool(fd, 'isClosed') })
    .onConflictDoUpdate({
      target: [partnerStatusMappings.partnerId, partnerStatusMappings.externalCode],
      set: { externalLabel: str(fd, 'externalLabel').slice(0, 300) || null, clientStatusId, isClosed: bool(fd, 'isClosed') },
    });
  refresh(page(partnerId));
  return done('Correspondance enregistrée.');
}

export async function deleteStatusMapping(id: string): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Correspondance inconnue.');
  const [m] = await db.delete(partnerStatusMappings).where(eq(partnerStatusMappings.id, id)).returning();
  if (m) refresh(page(m.partnerId));
  return done('Correspondance supprimée.');
}

/* ───────────── Correspondances de champs ───────────── */

export async function addFieldMapping(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  const partnerId = str(fd, 'partnerId');
  if (!isUuid(partnerId)) return fail('Partenaire inconnu.');
  const operation = str(fd, 'operation');
  if (!['submit_claim', 'upload_claim_file', 'send_claim_message'].includes(operation)) return fail('Opération invalide.');
  const source = str(fd, 'source');
  if (!MAPPING_SOURCES.some((s) => s.value === source)) return fail('Source invalide.');
  const dataType = str(fd, 'dataType');
  if (!(MAPPING_TYPES as readonly string[]).includes(dataType)) return fail('Type invalide.');
  const sourceField = str(fd, 'sourceField').slice(0, 200);
  const apiField = str(fd, 'apiField').slice(0, 200);
  if (!sourceField || !apiField) return fail('Champ source et champ de l’API requis.');
  const questionnaireId = str(fd, 'questionnaireId') || null;
  if (questionnaireId && !isUuid(questionnaireId)) return fail('Questionnaire inconnu.');
  const transformKind = str(fd, 'transform');
  const transform: Record<string, unknown> = { kind: ['upper', 'lower', 'trim', 'map', 'join'].includes(transformKind) ? transformKind : 'none' };
  if (transformKind === 'map') transform.map = mapLines(str(fd, 'transformMap'));
  if (transformKind === 'join') transform.separator = String(fd.get('separator') ?? ', ').slice(0, 10);
  await db.insert(partnerFieldMappings).values({
    partnerId,
    operation,
    questionnaireId,
    source,
    sourceField,
    apiField,
    dataType,
    format: str(fd, 'format').slice(0, 40) || null,
    transform,
    required: bool(fd, 'required'),
    position: Number(str(fd, 'position')) || 0,
  });
  refresh(page(partnerId));
  return done('Correspondance ajoutée.');
}

export async function deleteFieldMapping(id: string): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Correspondance inconnue.');
  const [m] = await db.delete(partnerFieldMappings).where(eq(partnerFieldMappings.id, id)).returning();
  if (m) refresh(page(m.partnerId));
  return done('Correspondance supprimée.');
}

/* ───────────── Statuts présentés aux clients ───────────── */

export async function saveClientStatus(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  const id = str(fd, 'id');
  if (id && !isUuid(id)) return fail('Statut inconnu.');
  const label = str(fd, 'label').slice(0, 200);
  if (!label) return fail('Libellé requis.');
  const values = { label, description: str(fd, 'description').slice(0, 1000) || null, position: Number(str(fd, 'position')) || 0, isClosed: bool(fd, 'isClosed') };
  if (id) await db.update(claimClientStatuses).set(values).where(eq(claimClientStatuses.id, id));
  else await db.insert(claimClientStatuses).values(values);
  refresh('/admin/espace-client/parametres');
  return done('Statut enregistré.');
}

export async function deleteClientStatus(id: string): Promise<ActionResult> {
  const g = await guard('ec:partners');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Statut inconnu.');
  const [used] = await db.select({ id: claims.id }).from(claims).where(eq(claims.clientStatusId, id)).limit(1);
  if (used) return fail('Ce statut est attribué à des dossiers : il ne peut pas être supprimé.');
  await db.delete(claimClientStatuses).where(eq(claimClientStatuses.id, id));
  refresh('/admin/espace-client/parametres');
  return done('Statut supprimé.');
}
