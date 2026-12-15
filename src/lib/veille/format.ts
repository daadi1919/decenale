/**
 * Affichage des dates du back-office de la veille : toujours dans le fuseau Europe/Paris,
 * quel que soit le fuseau du serveur (UTC sur Vercel). Les dates restent stockées en UTC.
 */
export const PARIS = 'Europe/Paris';

type DateInput = Date | string | number | null | undefined;

function toDate(d: DateInput): Date | null {
  if (d === null || d === undefined || d === '') return null;
  const v = d instanceof Date ? d : new Date(d);
  return Number.isNaN(v.getTime()) ? null : v;
}

/** Date et heure (ex. 15/12/26 00:23). */
export function fmtDateTime(d: DateInput, opts: { seconds?: boolean; fullYear?: boolean } = {}): string {
  const v = toDate(d);
  if (!v) return '—';
  return v.toLocaleString('fr-FR', {
    timeZone: PARIS,
    day: '2-digit',
    month: '2-digit',
    year: opts.fullYear ? 'numeric' : '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    ...(opts.seconds ? { second: '2-digit' } : {}),
  });
}

/** Date seule (ex. 15/12/2026). */
export function fmtDate(d: DateInput): string {
  const v = toDate(d);
  return v ? v.toLocaleDateString('fr-FR', { timeZone: PARIS }) : '—';
}

/** Durée lisible (ex. « 1 h 05 min », « 42 s »). */
export function fmtDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d} j ${h} h`;
  if (h) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
  return `${s} s`;
}
