import { campaignStatusInfo, consentInfo, contactStatusInfo, messageStatusInfo } from '@/lib/emailing/config';
import { Badge } from '@/components/admin/ui';

export const fmtDate = (d: Date | null | undefined, withTime = true) =>
  d ? d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) }) : '—';

export const nf = (n: number) => n.toLocaleString('fr-FR');

export function CampaignStatus({ status }: { status: string }) {
  const s = campaignStatusInfo(status);
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
export function MessageStatus({ status }: { status: string }) {
  const s = messageStatusInfo(status);
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
export function ContactStatus({ status }: { status: string }) {
  const s = contactStatusInfo(status);
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
export function Consent({ status }: { status: string }) {
  const s = consentInfo(status);
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

/** Barre de progression accessible (« 350 / 1 000 e-mails traités — 35 % »). */
export function Progress({ value, max, label, detail, tone = 'bg-brand' }: { value: number; max: number; label: string; detail?: string; tone?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-semibold text-ink">
          {nf(value)} / {nf(max)} {label} — {pct} %
        </span>
        {detail && <span className="text-xs text-muted">{detail}</span>}
      </div>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-mist" role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={label}>
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-1 text-2xl font-black text-navy">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}

export function Pagination({ page, total, pageSize, href }: { page: number; total: number; pageSize: number; href: (p: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pagination" className="mt-4 flex items-center justify-center gap-3 text-sm">
      {page > 1 && <a className="link" href={href(page - 1)}>← Précédent</a>}
      <span className="text-muted">Page {page} / {pages}</span>
      {page < pages && <a className="link" href={href(page + 1)}>Suivant →</a>}
    </nav>
  );
}
