/**
 * Calcul de la prochaine exécution d'une planification saisie dans le back-office.
 * Heures exprimées à l'heure de Paris. Aucune planification n'est créée par défaut :
 * sans planification (ou en mode manuel), une campagne ne s'exécute qu'à la demande.
 */
import type { ScheduleConfig } from './types';

export const SCHEDULE_TZ = 'Europe/Paris';

/** Décalage (minutes) entre l'heure de Paris et UTC à un instant donné. */
function tzOffsetMinutes(at: Date, timeZone = SCHEDULE_TZ): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000);
}

/** Convertit une date/heure locale de Paris en instant UTC. */
export function parisToUtc(y: number, m: number, d: number, hh: number, mm: number): Date {
  const guess = new Date(Date.UTC(y, m - 1, d, hh, mm));
  const off = tzOffsetMinutes(guess);
  const first = new Date(guess.getTime() - off * 60000);
  const off2 = tzOffsetMinutes(first);
  return off2 === off ? first : new Date(guess.getTime() - off2 * 60000);
}

function parisParts(at: Date) {
  const local = new Date(at.getTime() + tzOffsetMinutes(at) * 60000);
  return {
    y: local.getUTCFullYear(),
    m: local.getUTCMonth() + 1,
    d: local.getUTCDate(),
    wd: local.getUTCDay() || 7,
    hh: local.getUTCHours(),
    mm: local.getUTCMinutes(),
  };
}

const parseTime = (t: string) => {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(t.trim());
  return m ? { hh: Number(m[1]), mm: Number(m[2]) } : null;
};

export function isValidTime(t: string) {
  return parseTime(t) !== null;
}

/** Prochaine exécution strictement postérieure à `from`, ou null (exécution manuelle uniquement). */
export function nextRun(schedule: ScheduleConfig | null | undefined, from: Date): Date | null {
  if (!schedule || schedule.mode === 'manual') return null;
  if (schedule.mode === 'interval') {
    if (!(schedule.everyMinutes >= 1)) return null;
    return new Date(from.getTime() + schedule.everyMinutes * 60000);
  }
  const times = schedule.times
    .map(parseTime)
    .filter((t): t is { hh: number; mm: number } => t !== null)
    .sort((a, b) => a.hh * 60 + a.mm - (b.hh * 60 + b.mm));
  if (!times.length) return null;
  // Parcourt jusqu'à 400 jours : suffisant pour toute planification quotidienne ou mensuelle.
  for (let i = 0; i < 400; i++) {
    const day = parisParts(new Date(from.getTime() + i * 86400000));
    if (schedule.mode === 'daily' && schedule.weekdays?.length && !schedule.weekdays.includes(day.wd)) continue;
    if (schedule.mode === 'monthly' && !schedule.days.includes(day.d)) continue;
    for (const t of times) {
      const at = parisToUtc(day.y, day.m, day.d, t.hh, t.mm);
      if (at.getTime() > from.getTime()) return at;
    }
  }
  return null;
}

/** Vrai si l'instant est dans la plage horaire (heure de Paris). Plage vide = toujours. */
export function withinWindow(at: Date, start?: string, end?: string): boolean {
  const s = start ? parseTime(start) : null;
  const e = end ? parseTime(end) : null;
  if (!s || !e) return true;
  const p = parisParts(at);
  const now = p.hh * 60 + p.mm;
  const a = s.hh * 60 + s.mm;
  const b = e.hh * 60 + e.mm;
  return a <= b ? now >= a && now < b : now >= a || now < b;
}

/** Prochain instant (≥ at) situé dans la plage horaire. */
export function nextWindowStart(at: Date, start?: string, end?: string): Date {
  if (withinWindow(at, start, end)) return at;
  const s = parseTime(start ?? '')!;
  for (let i = 0; i < 2; i++) {
    const p = parisParts(new Date(at.getTime() + i * 86400000));
    const cand = parisToUtc(p.y, p.m, p.d, s.hh, s.mm);
    if (cand.getTime() >= at.getTime()) return cand;
  }
  return at;
}

export function describeSchedule(s: ScheduleConfig | null | undefined): string {
  if (!s || s.mode === 'manual') return 'Manuelle uniquement';
  if (s.mode === 'interval') return `Toutes les ${s.everyMinutes} min`;
  const days = ['', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
  if (s.mode === 'daily') return `Chaque jour${s.weekdays?.length ? ` (${s.weekdays.map((d) => days[d]).join(', ')})` : ''} à ${s.times.join(', ')}`;
  return `Le ${s.days.join(', ')} du mois à ${s.times.join(', ')}`;
}
