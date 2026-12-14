import Link from 'next/link';
import type { ReactNode } from 'react';

export const dateFr = (d: Date | string | null | undefined, withTime = false) => {
  if (!d) return '';
  const date = typeof d === 'string' ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d}T00:00:00Z` : d) : d;
  return date.toLocaleString('fr-FR', withTime ? { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' } : { timeZone: typeof d === 'string' && d.length === 10 ? 'UTC' : 'Europe/Paris', dateStyle: 'long' });
};

export function EcTitle({ title, intro, back, actions }: { title: string; intro?: ReactNode; back?: { href: string; label: string }; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        {back && (
          <Link href={back.href} className="mb-1 inline-block text-sm text-muted hover:text-navy">
            ← {back.label}
          </Link>
        )}
        <h1 className="text-2xl font-black text-navy sm:text-3xl">{title}</h1>
        {intro && <p className="mt-1 max-w-2xl text-muted">{intro}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function EcCard({ title, children, className = '', actions }: { title?: ReactNode; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={`rounded-2xl border border-line bg-white p-5 ${className}`}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          {title && <h2 className="text-lg font-extrabold text-navy">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Pill({ children, tone = 'bg-mist text-navy' }: { children: ReactNode; tone?: string }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${tone}`}>{children}</span>;
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-2xl border border-dashed border-line bg-white p-6 text-center text-muted">{children}</p>;
}

/** Bloc de page d'authentification (connexion, activation…). */
export function AuthCard({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-md py-8 sm:py-14">
      <div className="rounded-3xl border border-line bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-black text-navy">{title}</h1>
        {intro && <p className="mt-2 text-muted">{intro}</p>}
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}
