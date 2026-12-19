/**
 * Adaptateur Resend (https://resend.com/docs) : appels HTTP côté serveur uniquement.
 * - POST /emails avec l'en-tête Idempotency-Key (conservée 24 h par Resend) ;
 * - erreurs : 429 rate_limit_exceeded / daily_quota_exceeded / monthly_quota_exceeded,
 *   401/403 (clé, domaine), 409 concurrent_idempotent_requests / invalid_idempotent_request ;
 * - en-têtes x-resend-daily-quota / x-resend-monthly-quota : consommation constatée ;
 * - webhooks signés selon Svix (svix-id, svix-timestamp, svix-signature).
 * La clé API n'est jamais journalisée ni renvoyée.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { EmailProvider, NormalizedEvent, NormalizedEventType, OutgoingEmail, SendResult } from './types';

const API = 'https://api.resend.com';
const UA = 'MisterDecennale-Emailing/1.0';

export const RESEND_INFO = { key: 'resend', label: 'Resend', requiresExplicitOptIn: true, quotaTimeZone: 'UTC', real: true, maxRequestsPerSecond: 5 } as const;

/** Vérification Svix : HMAC-SHA256 de « id.timestamp.corps » avec le secret décodé (base64, préfixe whsec_). */
export function verifySvixSignature(secret: string, rawBody: string, headers: { id: string | null; timestamp: string | null; signature: string | null }, nowSec = Math.floor(Date.now() / 1000), toleranceSec = 300): boolean {
  const { id, timestamp, signature } = headers;
  if (!secret || !id || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > toleranceSec) return false;
  let key: Buffer;
  try {
    key = Buffer.from(secret.startsWith('whsec_') ? secret.slice(6) : secret, 'base64');
  } catch {
    return false;
  }
  if (!key.length) return false;
  const expected = Buffer.from(createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest('base64'));
  return signature.split(' ').some((part) => {
    const [version, sig] = part.split(',');
    if (version !== 'v1' || !sig) return false;
    const got = Buffer.from(sig);
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

const EVENT_TYPES: Record<string, NormalizedEventType> = {
  'email.sent': 'sent',
  'email.delivered': 'delivered',
  'email.delivery_delayed': 'delayed',
  'email.bounced': 'bounced',
  'email.complained': 'complained',
  'email.failed': 'failed',
  'email.suppressed': 'suppressed',
  'email.opened': 'opened',
  'email.clicked': 'clicked',
};

export function parseResendEvent(rawBody: string, eventId: string): NormalizedEvent | null {
  let body: { type?: string; created_at?: string; data?: Record<string, unknown> };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (!body || typeof body.type !== 'string') return null;
  const data = body.data ?? {};
  const bounce = (data.bounce ?? {}) as { type?: string; subType?: string; message?: string };
  const failed = (data.failed ?? {}) as { reason?: string };
  const type = EVENT_TYPES[body.type] ?? 'other';
  const occurred = body.created_at ? new Date(body.created_at) : null;
  return {
    eventId,
    type,
    rawType: body.type,
    providerMessageId: typeof data.email_id === 'string' ? data.email_id : null,
    occurredAt: occurred && !Number.isNaN(occurred.getTime()) ? occurred : null,
    // Resend ne marque un message « bounced » qu'après ses propres relances ; un rejet indiqué
    // explicitement comme temporaire n'entraîne pas d'exclusion.
    permanent: type === 'bounced' ? !/transient|temporary/i.test(String(bounce.type ?? '')) : type === 'complained' || type === 'suppressed',
    detail: String(bounce.message ?? failed.reason ?? bounce.subType ?? '').slice(0, 500),
  };
}

async function errorOf(res: Response): Promise<{ name: string; message: string }> {
  try {
    const j = (await res.json()) as { name?: string; message?: string };
    return { name: String(j.name ?? ''), message: String(j.message ?? '').slice(0, 300) };
  } catch {
    return { name: '', message: `HTTP ${res.status}` };
  }
}

export function classifyResendError(status: number, name: string, message: string, retryAfter: number): SendResult {
  const msg = `${name || `HTTP ${status}`}${message ? ` : ${message}` : ''}`;
  if (status === 429) {
    if (name === 'daily_quota_exceeded') return { kind: 'quota_exceeded', scope: 'daily', message: msg };
    if (name === 'monthly_quota_exceeded') return { kind: 'quota_exceeded', scope: 'monthly', message: msg };
    return { kind: 'rate_limited', retryAfterSec: Math.max(1, retryAfter || 1), message: msg };
  }
  if (status === 401 || status === 403) return { kind: 'config_error', message: msg };
  if (status === 409 && name === 'concurrent_idempotent_requests') return { kind: 'temporary', message: msg, ambiguous: true };
  // Même clé, contenu différent : impossible de savoir sans vérification ; jamais renvoyé automatiquement.
  if (status === 409) return { kind: 'temporary', message: msg, ambiguous: true };
  if (status === 400 || status === 422) return { kind: 'rejected', message: msg };
  if (status >= 500) return { kind: 'temporary', message: msg, ambiguous: true };
  return { kind: 'rejected', message: msg };
}

export function createResendProvider(apiKey: string, opts: { webhookSecret?: string | null; fetchImpl?: typeof fetch; timeoutMs?: number } = {}): EmailProvider {
  const f = opts.fetchImpl ?? fetch;
  const headersFor = (extra: Record<string, string> = {}) => ({ Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'User-Agent': UA, ...extra });
  return {
    ...RESEND_INFO,
    async send(email: OutgoingEmail, idempotencyKey: string): Promise<SendResult> {
      let res: Response;
      try {
        res = await f(`${API}/emails`, {
          method: 'POST',
          headers: headersFor({ 'Idempotency-Key': idempotencyKey.slice(0, 256) }),
          body: JSON.stringify({
            from: email.from,
            to: [email.to],
            subject: email.subject,
            html: email.html,
            text: email.text,
            ...(email.replyTo ? { reply_to: email.replyTo } : {}),
            headers: email.headers,
            tags: email.tags,
          }),
          signal: AbortSignal.timeout(opts.timeoutMs ?? 15000),
        });
      } catch (err) {
        // Délai dépassé ou connexion coupée : l'API a peut-être reçu la requête.
        return { kind: 'temporary', message: `Réseau : ${(err as Error).name}`, ambiguous: true };
      }
      if (res.ok) {
        const j = (await res.json().catch(() => ({}))) as { id?: string };
        const daily = Number(res.headers.get('x-resend-daily-quota'));
        const monthly = Number(res.headers.get('x-resend-monthly-quota'));
        if (!j.id) return { kind: 'temporary', message: 'Réponse sans identifiant de message.', ambiguous: true };
        return { kind: 'accepted', providerMessageId: j.id, usage: { daily: Number.isFinite(daily) && daily > 0 ? daily : undefined, monthly: Number.isFinite(monthly) && monthly > 0 ? monthly : undefined } };
      }
      const { name, message } = await errorOf(res);
      return classifyResendError(res.status, name, message, Number(res.headers.get('retry-after') ?? 0));
    },
    async testConnection({ domain }) {
      try {
        const res = await f(`${API}/domains`, { headers: headersFor(), signal: AbortSignal.timeout(10000) });
        if (res.status === 401 || res.status === 403) {
          const { name, message } = await errorOf(res);
          // Une clé limitée à l'envoi est valide mais ne peut pas lister les domaines.
          if (name === 'restricted_api_key' && !/not active/i.test(message)) return { ok: true, message: 'Clé valide (accès limité à l’envoi) : la vérification du domaine n’est pas possible avec cette clé.' };
          return { ok: false, message: `Clé refusée par Resend (${name || res.status}).` };
        }
        if (!res.ok) return { ok: false, message: `Resend a répondu ${res.status}.` };
        const j = (await res.json()) as { data?: { name?: string; status?: string }[] };
        if (!domain) return { ok: true, message: 'Clé valide. Renseignez le domaine d’envoi pour vérifier son état.' };
        const d = (j.data ?? []).find((x) => x.name === domain);
        if (!d) return { ok: false, message: `Clé valide, mais le domaine « ${domain} » n’est pas déclaré dans ce compte Resend.` };
        return d.status === 'verified' ? { ok: true, message: `Clé valide, domaine « ${domain} » vérifié.` } : { ok: false, message: `Domaine « ${domain} » déclaré mais non vérifié (état : ${d.status ?? 'inconnu'}).` };
      } catch (err) {
        return { ok: false, message: `Connexion impossible (${(err as Error).name}).` };
      }
    },
    verifyWebhook(rawBody, headers, nowSec) {
      if (!opts.webhookSecret) return false;
      return verifySvixSignature(opts.webhookSecret, rawBody, { id: headers.get('svix-id'), timestamp: headers.get('svix-timestamp'), signature: headers.get('svix-signature') }, nowSec);
    },
    parseWebhook(rawBody, headers) {
      const id = headers.get('svix-id');
      return id ? parseResendEvent(rawBody, id) : null;
    },
  };
}
