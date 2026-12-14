/**
 * Analyse du site officiel d'une entreprise : uniquement les coordonnées professionnelles
 * publiées par l'entreprise elle-même (liens tel:/mailto:, mentions légales, page contact).
 * - Respect du fichier robots.txt ; nombre de pages limité ; aucune recherche de coordonnées privées.
 * - Le SIREN trouvé sur le site confirme la correspondance (confiance élevée).
 * - Protection contre les adresses internes (SSRF) : seuls les hôtes publics sont interrogés.
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { FREEMAIL_DOMAINS, hostnameOf, normalizeEmail, normalizePhone, normalizeUrl } from '../normalize';
import { sourceFetch, userAgent } from '../engine/http';
import type { Ctx } from '../engine/context';

export interface FoundContact {
  kind: 'phone' | 'email' | 'contact_page' | 'website';
  value: string;
  normalized: string;
  sourceUrl: string;
  confidence: number;
}

export interface WebsiteScan {
  pages: string[];
  sirenFound: boolean;
  contacts: FoundContact[];
  blockedByRobots: boolean;
  error?: string;
}

function privateIp(ip: string): boolean {
  if (isIP(ip) === 6) return ip === '::1' || /^f[cd]/i.test(ip) || /^fe80/i.test(ip) || ip.startsWith('::ffff:') && privateIp(ip.slice(7));
  const [a, b] = ip.split('.').map(Number) as [number, number];
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

export async function isPublicHost(host: string): Promise<boolean> {
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (isIP(host)) return !privateIp(host);
  try {
    const addrs = await dnsLookup(host, { all: true });
    return addrs.length > 0 && addrs.every((a) => !privateIp(a.address));
  } catch {
    return false;
  }
}

/** robots.txt simplifié : règles Disallow du groupe « * » ou de notre agent. */
export function robotsAllows(robots: string, path: string, agent = 'mdecennale-veille'): boolean {
  let applies = false;
  let matchedSpecific = false;
  const rules: { allow: boolean; path: string }[] = [];
  const specific: { allow: boolean; path: string }[] = [];
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const val = m[2]!.trim();
    if (key === 'user-agent') {
      const ua = val.toLowerCase();
      applies = ua === '*' || agent.startsWith(ua);
      if (ua !== '*' && agent.startsWith(ua)) matchedSpecific = true;
      continue;
    }
    if (!applies || (key !== 'disallow' && key !== 'allow')) continue;
    const target = matchedSpecific ? specific : rules;
    target.push({ allow: key === 'allow', path: val });
  }
  const list = matchedSpecific ? specific : rules;
  let best: { allow: boolean; path: string } | null = null;
  for (const r of list) {
    if (!r.path) continue;
    if (path.startsWith(r.path) && (!best || r.path.length > best.path.length)) best = r;
  }
  return best ? best.allow : true;
}

const decode = (s: string) =>
  s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));

export function extractFromHtml(html: string, pageUrl: string, siren: string) {
  const text = decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
  const digits = text.replace(/[\s.]/g, '');
  const sirenFound = digits.includes(siren);
  const phones = new Set<string>();
  const emails = new Set<string>();
  const links: { href: string; label: string }[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = decode(m[1]!.trim());
    const label = decode(m[2]!.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (/^tel:/i.test(href)) phones.add(href.slice(4));
    else if (/^mailto:/i.test(href)) emails.add(href.slice(7));
    else links.push({ href, label });
  }
  // Numéros et adresses visibles dans le texte de la page (publiés par l'entreprise).
  for (const m of text.matchAll(/(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/g)) phones.add(m[0]);
  for (const m of text.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)) emails.add(m[0]);
  const candidates = links
    .filter((l) => /mentions|legal|l[ée]gales|contact|nous-contacter|coordonn|qui-sommes|a-propos|about|cgv|imprint/i.test(`${l.href} ${l.label}`))
    .map((l) => {
      try {
        return new URL(l.href, pageUrl).toString().split('#')[0]!;
      } catch {
        return null;
      }
    })
    .filter((u): u is string => u !== null && hostnameOf(u) === hostnameOf(pageUrl));
  const contactPage = links
    .map((l) => ({ ...l, abs: (() => { try { return new URL(l.href, pageUrl).toString().split('#')[0]!; } catch { return null; } })() }))
    .find((l) => l.abs && hostnameOf(l.abs) === hostnameOf(pageUrl) && /contact/i.test(`${l.href} ${l.label}`))?.abs ?? null;
  return { sirenFound, phones: [...phones], emails: [...emails], candidates: [...new Set(candidates)], contactPage };
}

async function getText(ctx: Ctx, url: string): Promise<{ ok: boolean; status: number; body: string; finalUrl: string }> {
  const host = hostnameOf(url);
  if (!host || !(await isPublicHost(host))) return { ok: false, status: 0, body: '', finalUrl: url };
  const res = await sourceFetch(ctx, 'website', url, { headers: { accept: 'text/html,text/plain', 'user-agent': userAgent(ctx) }, redirect: 'follow' }, { retries: 0, timeoutMs: 15000, okStatuses: [404, 403, 410, 401] });
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || !/text\/(html|plain)|application\/xhtml/.test(type)) return { ok: false, status: res.status, body: '', finalUrl: res.url || url };
  const buf = await res.arrayBuffer();
  return { ok: true, status: res.status, body: new TextDecoder().decode(buf.slice(0, 1_500_000)), finalUrl: res.url || url };
}

export async function scanWebsite(ctx: Ctx, siteUrl: string, siren: string, opts: { maxPages: number; declared: boolean }): Promise<WebsiteScan> {
  const start = normalizeUrl(siteUrl);
  if (!start) return { pages: [], sirenFound: false, contacts: [], blockedByRobots: false, error: 'URL invalide' };
  const origin = new URL(start).origin;
  const host = hostnameOf(start)!;
  let robots = '';
  try {
    const r = await getText(ctx, `${origin}/robots.txt`);
    if (r.ok) robots = r.body;
  } catch {
    /* robots.txt absent : exploration autorisée */
  }
  const queue = [start];
  const seen = new Set<string>();
  const out: WebsiteScan = { pages: [], sirenFound: false, contacts: [], blockedByRobots: false };
  const raw: { phones: Map<string, string>; emails: Map<string, string>; contact: string | null } = { phones: new Map(), emails: new Map(), contact: null };
  while (queue.length && out.pages.length < opts.maxPages && Date.now() < ctx.deadline - 10000) {
    const url = queue.shift()!;
    if (seen.has(url)) continue;
    seen.add(url);
    if (!robotsAllows(robots, new URL(url).pathname)) {
      out.blockedByRobots = true;
      continue;
    }
    let page;
    try {
      page = await getText(ctx, url);
    } catch (err) {
      out.error = (err as Error).message;
      continue;
    }
    if (!page.ok) continue;
    out.pages.push(page.finalUrl);
    const found = extractFromHtml(page.body, page.finalUrl, siren);
    if (found.sirenFound) out.sirenFound = true;
    found.phones.forEach((p) => !raw.phones.has(p) && raw.phones.set(p, page.finalUrl));
    found.emails.forEach((e) => !raw.emails.has(e) && raw.emails.set(e, page.finalUrl));
    if (found.contactPage && !raw.contact) raw.contact = found.contactPage;
    for (const c of found.candidates) if (!seen.has(c)) queue.push(c);
  }
  // Confiance : site déclaré au registre ou SIREN publié sur le site → élevée ; sinon prudente.
  const baseConf = out.sirenFound ? 90 : opts.declared ? 75 : 40;
  if (out.pages.length) out.contacts.push({ kind: 'website', value: start, normalized: start, sourceUrl: out.pages[0]!, confidence: baseConf });
  for (const [v, src] of raw.phones) {
    const n = normalizePhone(v);
    if (n) out.contacts.push({ kind: 'phone', value: v.trim(), normalized: n, sourceUrl: src, confidence: baseConf });
  }
  for (const [v, src] of raw.emails) {
    const n = normalizeEmail(v);
    if (!n || /\.(png|jpe?g|gif|svg|webp)$/i.test(n) || /example\.|sentry|wixpress/i.test(n)) continue;
    const domain = n.split('@')[1]!;
    const sameDomain = domain === host || host.endsWith(`.${domain}`) || domain.endsWith(`.${host}`);
    const conf = sameDomain ? baseConf : FREEMAIL_DOMAINS.has(domain) ? Math.min(baseConf, 50) : Math.min(baseConf, 35);
    out.contacts.push({ kind: 'email', value: v.trim(), normalized: n, sourceUrl: src, confidence: conf });
  }
  if (raw.contact) {
    const n = normalizeUrl(raw.contact);
    if (n) out.contacts.push({ kind: 'contact_page', value: raw.contact, normalized: n, sourceUrl: raw.contact, confidence: baseConf });
  }
  return out;
}
