import Link from 'next/link';
import { safeHref } from '@/lib/security/safe-href';
import type { NavItem } from '@/lib/content/nav-types';
import type { Settings } from '@/lib/settings/definitions';
import { QuoteLink } from '@/components/forms/QuoteLink';
import { Logo } from './Logo';
import { MobileNav } from './MobileNav';

export function Header({ settings, items }: { settings: Settings; items: NavItem[] }) {
  const s = settings.site;
  return (
    <>
      <a href="#contenu" className="sr-only z-50 bg-navy px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        Aller au contenu
      </a>
      {s.announcement && <div className="bg-navy px-4 py-2 text-center text-[0.85rem] text-[#dbe7f3]">{s.announcement}</div>}
      <header className="relative border-b border-transparent bg-white">
        <div className="container-site flex items-center justify-between gap-3 py-3.5 sm:py-4">
          <Logo settings={settings} />
          {items.length > 0 && (
            <nav aria-label="Menu principal" className="hidden lg:block">
              <ul className="flex items-center gap-1">
                {items.map((it) => (
                  <li key={it.href + it.label}>
                    <Link href={safeHref(it.href)} className="rounded-full px-3 py-2 font-display font-bold text-navy hover:bg-mist">
                      {it.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <div className="flex items-center gap-2">
            <Link href="/espace-client" className="hidden rounded-full px-3 py-2 font-display text-sm font-bold text-navy hover:bg-mist md:inline-flex">
              Espace client
            </Link>
            {s.callbackLabel && (
              <button type="button" data-open-callback="" className="btn-secondary btn-sm hidden sm:inline-flex">
                {s.callbackLabel}
              </button>
            )}
            {s.headerCtaLabel && (
              s.headerCtaHref === '/devis' || !s.headerCtaHref ? (
                <QuoteLink className="btn btn-sm">{s.headerCtaLabel}</QuoteLink>
              ) : (
                <Link href={safeHref(s.headerCtaHref)} className="btn btn-sm">{s.headerCtaLabel}</Link>
              )
            )}
            <MobileNav items={items} />
          </div>
        </div>
      </header>
    </>
  );
}
