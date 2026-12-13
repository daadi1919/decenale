import Link from 'next/link';
import { safeHref } from '@/lib/security/safe-href';
import type { NavItem } from '@/lib/content/nav-types';
import type { Settings } from '@/lib/settings/definitions';
import { interpolate } from '@/lib/content/interpolate';
import { Logo } from './Logo';
import { telHref } from './Header';

export function Footer({ settings, columns }: { settings: Settings; columns: NavItem[] }) {
  const vars = settings as unknown as Record<string, Record<string, unknown>>;
  const c = settings.contact;
  return (
    <footer className="mt-auto border-t border-white/10 bg-(--s-ink) pb-24 text-[0.95rem] text-[#b9c3c4] md:pb-0">
      <div className="s-container grid gap-x-10 gap-y-10 py-14 md:grid-cols-2 lg:grid-cols-[1.4fr_repeat(3,1fr)] lg:py-16">
        <div className="max-w-sm">
          <Logo settings={settings} tone="light" />
          {settings.site.tagline && <p className="mt-4">{settings.site.tagline}</p>}
          {(c.phone || c.email || c.address) && (
            <address className="mt-6 grid gap-1.5 not-italic">
              {c.phone && (
                <a className="w-fit text-[1.15rem] font-bold text-white tabular-nums hover:underline" href={telHref(c.phone)}>
                  {c.phone}
                </a>
              )}
              {c.openingHours && <span className="text-[0.9rem]">{c.openingHours}</span>}
              {c.email && (
                <a className="w-fit font-semibold text-white hover:underline" href={`mailto:${c.email}`}>
                  {c.email}
                </a>
              )}
              {c.address && <span className="whitespace-pre-line">{c.address}</span>}
            </address>
          )}
        </div>
        {columns.map((col) => (
          <nav key={col.label} aria-label={col.label}>
            <h2 className="text-[0.95rem] font-bold text-white">{col.label}</h2>
            <ul className="mt-3 grid gap-0.5">
              {(col.children ?? []).map((l) => (
                <li key={l.href + l.label}>
                  <Link href={safeHref(l.href)} className="inline-flex min-h-10 items-center underline-offset-4 hover:text-white hover:underline">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      {settings.site.footerText && (
        <div className="border-t border-white/10">
          <p className="s-container py-6 text-[0.85rem] leading-relaxed text-[#9fabac]">{interpolate(settings.site.footerText, vars, '[à compléter]')}</p>
        </div>
      )}
    </footer>
  );
}
