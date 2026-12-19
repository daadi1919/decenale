/**
 * Calendrier d'envoi : jour et heure dans le fuseau métier (Europe/Paris par défaut), jours et
 * plages autorisés, répartition progressive des envois, estimation de la date de fin.
 * Les quotas du fournisseur sont comptés sur son propre fuseau (UTC pour Resend). Fichier pur.
 */

export interface ZonedParts {
  /** AAAA-MM-JJ */
  day: string;
  /** AAAA-MM */
  month: string;
  /** 1 = lundi … 7 = dimanche */
  weekday: number;
  /** minutes depuis minuit */
  minutes: number;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
    fmtCache.set(tz, f);
  }
  return f;
}

const WD: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

export function zoned(date: Date, tz: string): ZonedParts {
  const p = Object.fromEntries(fmt(tz).formatToParts(date).map((x) => [x.type, x.value]));
  const day = `${p.year}-${p.month}-${p.day}`;
  return { day, month: day.slice(0, 7), weekday: WD[p.weekday!] ?? 1, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

export const parseHm = (s: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

export interface Window {
  days: number[];
  start: string;
  end: string;
}

/** Plage effective d'une campagne : ses propres réglages, sinon ceux de la configuration. */
export function effectiveWindow(campaign: { sendDays: number[]; windowStart: string; windowEnd: string }, global: Window): Window {
  return {
    days: campaign.sendDays.length ? campaign.sendDays : global.days,
    start: campaign.windowStart || global.start,
    end: campaign.windowEnd || global.end,
  };
}

export function inWindow(date: Date, tz: string, w: Window): boolean {
  const z = zoned(date, tz);
  const s = parseHm(w.start) ?? 0;
  const e = parseHm(w.end) ?? 1440;
  return w.days.includes(z.weekday) && z.minutes >= s && z.minutes < e;
}

/**
 * Nombre d'envois autorisés « à cette heure » pour répartir le quota du jour sur la plage :
 * cible = quota × fraction écoulée de la plage (plus un créneau d'avance). Les envois en retard
 * sont rattrapés aux créneaux suivants ; en fin de plage, la cible vaut le quota entier.
 */
export function pacedTarget(limit: number, w: Window, date: Date, tz: string, slotMinutes = 10): number {
  if (limit <= 0) return 0;
  const z = zoned(date, tz);
  const s = parseHm(w.start) ?? 0;
  const e = parseHm(w.end) ?? 1440;
  if (e <= s) return limit;
  const fraction = Math.min(1, Math.max(0, (z.minutes - s + slotMinutes) / (e - s)));
  return Math.min(limit, Math.max(1, Math.ceil(limit * fraction)));
}

/** Prochain début de plage autorisée (pour afficher « Prochaine reprise »). */
export function nextWindowStart(from: Date, tz: string, w: Window): Date | null {
  const s = parseHm(w.start) ?? 0;
  const e = parseHm(w.end) ?? 1440;
  if (!w.days.length) return null;
  if (inWindow(from, tz, w)) return from;
  // Parcours par pas de 5 minutes sur 8 jours au plus (robuste aux changements d'heure).
  const step = 5 * 60_000;
  let t = Math.ceil(from.getTime() / step) * step;
  for (let i = 0; i < (8 * 1440) / 5; i++, t += step) {
    const z = zoned(new Date(t), tz);
    if (w.days.includes(z.weekday) && z.minutes >= s && z.minutes < e) return new Date(t);
  }
  return null;
}

/** Début du jour suivant dans un fuseau donné (minuit local), utile pour la reprise après quota. */
export function nextDayStart(from: Date, tz: string): Date {
  const today = zoned(from, tz).day;
  let t = from.getTime() + 60_000;
  for (let i = 0; i < 26 * 12 && zoned(new Date(t), tz).day === today; i++) t += 5 * 60_000;
  return new Date(Math.floor(t / 60_000) * 60_000);
}

/**
 * Date de fin estimée : jours autorisés successifs à `perDay` envois (le quota global est partagé
 * avec les autres campagnes, l'estimation suppose qu'elle en dispose seule).
 */
export function estimateEnd(opts: { remaining: number; perDay: number; start: Date; tz: string; window: Window; endAt?: Date | null }): { date: Date | null; days: number; truncated: boolean } {
  const { remaining, perDay, tz, window } = opts;
  if (remaining <= 0) return { date: opts.start, days: 0, truncated: false };
  if (perDay <= 0 || !window.days.length) return { date: null, days: 0, truncated: false };
  let left = remaining;
  let days = 0;
  let t = opts.start.getTime();
  let last: Date | null = null;
  for (let i = 0; i < 3660 && left > 0; i++) {
    const z = zoned(new Date(t), tz);
    if (window.days.includes(z.weekday)) {
      left -= perDay;
      days++;
      last = new Date(t);
    }
    t += 86400000;
  }
  const truncated = !!(opts.endAt && last && last > opts.endAt);
  return { date: last, days, truncated };
}

/** Clés de compteurs : jour métier, jour et mois du fournisseur (UTC pour Resend). */
export function quotaKeys(now: Date, tz: string, provider: string, providerTz = 'UTC') {
  const biz = zoned(now, tz);
  const prov = zoned(now, providerTz);
  return {
    bizDay: biz.day,
    business: `biz:day:${biz.day}`,
    providerDay: `prov:${provider}:day:${prov.day}`,
    providerMonth: `prov:${provider}:month:${prov.month}`,
    campaign: (id: string) => `camp:${id}:day:${biz.day}`,
  };
}
