/**
 * Connecteur générique HTTP/JSON : entièrement piloté par la configuration saisie dans le
 * back-office (URL, authentification, en-têtes, opérations, chemins des réponses).
 * Il n'appelle que les opérations activées et n'extrait que les champs configurés.
 */
import { isPublicHost } from '@/lib/veille/connectors/website';
import { getPath } from '../questionnaire/engine';
import type { BinaryResult, ConnectorContext, ListItem, OperationConfig, OperationKey, OpInput, OpResult, PartnerConnector, PartnerRuntime } from './types';
import { OPERATIONS, OUTPUT_FIELDS } from './types';

const MAX_BODY_BYTES = 5 * 1024 * 1024;
const tokenCache = new Map<string, { token: string; expiresAt: number }>();

class ConfigError extends Error {}
class AuthFailure extends Error {}

export function renderTemplate(tpl: string, vars: Record<string, string | null | undefined>, encode = true): string {
  return tpl.replace(/\{([a-zA-Z]+\.[a-zA-Z]+)\}/g, (_, k: string) => {
    const v = vars[k];
    if (v === undefined || v === null || v === '') throw new ConfigError(`Variable « ${k} » indisponible pour cette opération.`);
    return encode ? encodeURIComponent(v) : v;
  });
}

/** Valide une URL appelée par le serveur : HTTPS et hôte public uniquement. */
export async function checkBaseUrl(raw: string): Promise<string | null> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return 'URL invalide ou absente.';
  }
  if (u.protocol !== 'https:') return 'L’URL doit utiliser HTTPS.';
  if (u.username || u.password) return 'L’URL ne doit pas contenir d’identifiants.';
  if (!(await isPublicHost(u.hostname))) return 'L’hôte de l’URL n’est pas une adresse publique.';
  return null;
}

async function oauthToken(ctx: ConnectorContext, rt: PartnerRuntime): Promise<string> {
  const key = `${rt.id}:${rt.environment}`;
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt > Date.now() + 30_000) return cached.token;
  const { tokenUrl, scope, audience } = rt.env.auth;
  const bad = await checkBaseUrl(tokenUrl);
  if (bad) throw new ConfigError(`URL du jeton OAuth : ${bad}`);
  const body = new URLSearchParams({ grant_type: 'client_credentials' });
  if (scope) body.set('scope', scope);
  if (audience) body.set('audience', audience);
  const basic = Buffer.from(`${rt.credentials.clientId ?? ''}:${rt.credentials.clientSecret ?? ''}`).toString('base64');
  const res = await ctx.fetchImpl(tokenUrl, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(ctx.timeoutMs),
  });
  const json = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
  if (!res.ok || !json?.access_token) throw new AuthFailure(`Obtention du jeton OAuth refusée (HTTP ${res.status}).`);
  tokenCache.set(key, { token: json.access_token, expiresAt: Date.now() + Math.max(60, json.expires_in ?? 300) * 1000 });
  return json.access_token;
}

async function authHeaders(ctx: ConnectorContext, rt: PartnerRuntime, url: URL, headers: Headers) {
  const a = rt.env.auth;
  const c = rt.credentials;
  switch (a.type) {
    case 'api_key_header':
      if (!a.headerName || !c.apiKey) throw new ConfigError('Clé d’API ou nom d’en-tête manquant.');
      headers.set(a.headerName, c.apiKey);
      break;
    case 'api_key_query':
      if (!a.queryName || !c.apiKey) throw new ConfigError('Clé d’API ou nom de paramètre manquant.');
      url.searchParams.set(a.queryName, c.apiKey);
      break;
    case 'bearer':
      if (!c.token) throw new ConfigError('Jeton manquant.');
      headers.set('Authorization', `Bearer ${c.token}`);
      break;
    case 'basic':
      if (!c.username) throw new ConfigError('Identifiant manquant.');
      headers.set('Authorization', `Basic ${Buffer.from(`${c.username}:${c.password ?? ''}`).toString('base64')}`);
      break;
    case 'oauth2_client_credentials':
      if (!c.clientId || !c.clientSecret) throw new ConfigError('Client ID ou secret OAuth manquant.');
      headers.set('Authorization', `Bearer ${await oauthToken(ctx, rt)}`);
      break;
  }
}

const isSuccess = (op: OperationConfig, status: number) => (op.successStatuses.length ? op.successStatuses.includes(status) : status >= 200 && status < 300);

/** 429/503 : refus avant traitement ; autres 5xx : effet inconnu si l'appel n'est pas idempotent. */
export function classifyHttp(status: number, idempotent: boolean): 'temporary' | 'permanent' | 'uncertain' {
  if (status === 429 || status === 503) return 'temporary';
  if (status >= 500) return idempotent ? 'temporary' : 'uncertain';
  return 'permanent';
}

function extract(obj: unknown, fields: Record<string, string>, allowed: string[]): ListItem {
  const out: ListItem = {};
  for (const f of allowed) {
    const path = fields[f];
    if (!path) continue;
    const v = getPath(obj, path);
    if (v !== undefined && v !== null && v !== '') out[f] = v;
  }
  return out;
}

/** Normalise la réponse selon la configuration de l'opération (fonction pure, testée). */
export function normalizeResponse(opKey: OperationKey, op: OperationConfig, json: unknown): unknown {
  const kind = OPERATIONS.find((o) => o.key === opKey)?.kind;
  const allowed = OUTPUT_FIELDS[opKey] ?? [];
  if (kind === 'list') {
    const listRaw = op.listPath ? getPath(json, op.listPath) : json;
    const items = Array.isArray(listRaw) ? listRaw : [];
    return items.map((it) => {
      const item = extract(it, op.fields, allowed);
      if (opKey === 'list_contracts' && op.guaranteesPath) {
        const g = getPath(it, op.guaranteesPath);
        if (Array.isArray(g))
          item.guarantees = g
            .map((x) => {
              const label = op.guaranteeFields.label ? getPath(x, op.guaranteeFields.label) : undefined;
              const ceiling = op.guaranteeFields.ceiling ? getPath(x, op.guaranteeFields.ceiling) : undefined;
              const deductible = op.guaranteeFields.deductible ? getPath(x, op.guaranteeFields.deductible) : undefined;
              return label ? { label: String(label), ceiling: ceiling === undefined ? null : String(ceiling), deductible: deductible === undefined ? null : String(deductible) } : null;
            })
            .filter(Boolean);
      }
      if (opKey === 'list_contract_documents' && item.kind !== undefined) item.isAttestation = op.attestationValues.includes(String(item.kind));
      return item;
    });
  }
  return extract(json, op.fields, allowed);
}

async function execute(ctx: ConnectorContext, rt: PartnerRuntime, opKey: OperationKey, input: OpInput): Promise<OpResult<unknown>> {
  const op = rt.operations[opKey];
  if (!op?.enabled || !op.path) return { ok: false, kind: 'unsupported', error: 'Opération non configurée pour ce partenaire.' };
  const kind = OPERATIONS.find((o) => o.key === opKey)?.kind;
  const idempotent = op.method === 'GET' || Boolean(op.idempotencyHeader && input.idempotencyKey);
  const headers = new Headers({ Accept: kind === 'binary' ? '*/*' : 'application/json' });
  const request: Record<string, unknown> = { method: op.method, operation: opKey };
  let url: URL;
  let body: BodyInit | undefined;
  try {
    const bad = await checkBaseUrl(rt.env.baseUrl);
    if (bad) return { ok: false, kind: 'config', error: `URL de base : ${bad}` };
    const base = rt.env.baseUrl.endsWith('/') ? rt.env.baseUrl : `${rt.env.baseUrl}/`;
    const docUrl = input.vars['document.url'];
    if (opKey === 'download_document' && op.path === '{document.url}' && docUrl) {
      const badDoc = await checkBaseUrl(docUrl);
      if (badDoc) return { ok: false, kind: 'config', error: `URL du document : ${badDoc}` };
      url = new URL(docUrl);
    } else {
      url = new URL(renderTemplate(op.path, input.vars).replace(/^\//, ''), base);
      if (url.origin !== new URL(base).origin) return { ok: false, kind: 'config', error: 'Le chemin doit rester sur l’hôte de l’URL de base.' };
    }
    for (const q of op.query) url.searchParams.set(q.name, renderTemplate(q.value, input.vars, false));
    for (const h of rt.env.headers) headers.set(h.name, h.value);
    if (url.origin === new URL(base).origin) await authHeaders(ctx, rt, url, headers);
    if (op.idempotencyHeader && input.idempotencyKey) headers.set(op.idempotencyHeader, input.idempotencyKey);
    if (op.bodyMode === 'json') {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(input.body ?? {});
    } else if (op.bodyMode === 'multipart') {
      if (!input.file || !op.fileField) return { ok: false, kind: 'config', error: 'Fichier ou nom du champ fichier manquant.' };
      const fd = new FormData();
      for (const [k, v] of Object.entries(input.body ?? {})) fd.set(k, typeof v === 'string' ? v : JSON.stringify(v));
      fd.set(op.fileField, new Blob([new Uint8Array(input.file.data)], { type: input.file.contentType }), input.file.filename);
      body = fd;
    }
    request.url = `${url.origin}${url.pathname}`;
    request.bodyKeys = input.body ? Object.keys(input.body) : [];
  } catch (e) {
    if (e instanceof AuthFailure) return { ok: false, kind: 'permanent', error: e.message, request };
    return { ok: false, kind: 'config', error: e instanceof Error ? e.message : 'Configuration invalide.', request };
  }

  let res: Response;
  try {
    res = await ctx.fetchImpl(url, { method: op.method, headers, body, redirect: 'error', signal: AbortSignal.timeout(ctx.timeoutMs) });
  } catch (e) {
    // Sans réponse, on ne sait pas si le partenaire a reçu la demande.
    return { ok: false, kind: idempotent ? 'temporary' : 'uncertain', error: `Aucune réponse exploitable (${e instanceof Error ? e.name : 'erreur réseau'}).`, request };
  }

  const retryAfter = Number(res.headers.get('retry-after'));
  const retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined;
  if (kind === 'binary') {
    if (!isSuccess(op, res.status)) return { ok: false, kind: classifyHttp(res.status, true), error: `Le partenaire a répondu HTTP ${res.status}.`, status: res.status, request, retryAfterMs };
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 25 * 1024 * 1024) return { ok: false, kind: 'permanent', error: 'Document trop volumineux (25 Mo maximum).', status: res.status, request };
    const cd = res.headers.get('content-disposition') ?? '';
    const filename = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd)?.[1];
    let decoded: string | undefined;
    try {
      decoded = filename ? decodeURIComponent(filename) : undefined;
    } catch {
      decoded = filename;
    }
    const data: BinaryResult = { data: buf, contentType: res.headers.get('content-type')?.split(';')[0]?.trim() || 'application/octet-stream', filename: decoded };
    return { ok: true, data, status: res.status, request };
  }

  const text = await res.text().catch(() => '');
  let json: unknown = null;
  if (text && text.length <= MAX_BODY_BYTES) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  const raw = json ?? (text ? text.slice(0, 2000) : null);
  if (!isSuccess(op, res.status)) {
    return { ok: false, kind: classifyHttp(res.status, idempotent), error: `Le partenaire a répondu HTTP ${res.status}.`, status: res.status, raw, request, retryAfterMs };
  }
  return { ok: true, data: normalizeResponse(opKey, op, json), status: res.status, raw, request };
}

export const genericHttpConnector: PartnerConnector = {
  key: 'generic-http',
  label: 'API HTTP/JSON configurable',
  description:
    'Pour les API REST documentées par le partenaire : URL de base par environnement, authentification, en-têtes, opérations (méthode, chemin, paramètres) et lecture des réponses se configurent dans le back-office, sans redéploiement.',
  configurable: true,
  supports: (rt, op) => Boolean(rt.operations[op]?.enabled && rt.operations[op]?.path),
  execute,
};
