import Link from 'next/link';
import { safeHref } from '@/lib/security/safe-href';
import type { NavItem } from '@/lib/content/nav-types';
import type { Settings } from '@/lib/settings/definitions';
import { interpolate } from '@/lib/content/interpolate';
import { Logo } from './Logo';

export function Footer({ settings, columns }: { settings: Settings; columns: NavItem[] }) {
  const vars = settings as unknown as Record<string, Record<string, unknown>>;
  const c = settings.contact;
  return (
    <footer className="mt-auto bg-mist pb-24 text-[0.9rem] text-muted sm:pb-0">
      <div className="container-site grid gap-10 py-12 md:grid-cols-[1.3fr_repeat(3,1fr)]">
        <div>
          <Logo settings={settings} idSuffix="f" />
          {settings.site.tagline && <p className="mt-3">{settings.site.tagline}</p>}
          {(c.phone || c.email) && (
            <p className="mt-3 grid gap-1">
              {c.phone && <a className="font-semibold text-navy hover:underline" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>{c.phone}</a>}
              {c.email && <a className="font-semibold text-navy hover:underline" href={`mailto:${c.email}`}>{c.email}</a>}
            </p>
          )}
        </div>
        {columns.map((col) => (
          <nav key={col.label} aria-label={col.label}>
            <h2 className="mb-3 font-display text-base font-extrabold">{col.label}</h2>
            <ul className="grid gap-2">
              {(col.children ?? []).map((l) => (
                <li key={l.href + l.label}>
                  <Link href={safeHref(l.href)} className="hover:text-navy hover:underline">{l.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      {settings.site.footerText && (
        <div className="border-t border-line">
          <p className="container-site py-6 text-[0.8rem]">{interpolate(settings.site.footerText, vars, '[à compléter]')}</p>
        </div>
      )}
    </footer>
  );
}
