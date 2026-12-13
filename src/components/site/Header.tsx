import Link from 'next/link';
import { safeHref } from '@/lib/security/safe-href';
import type { NavItem } from '@/lib/content/nav-types';
import type { Settings } from '@/lib/settings/definitions';
import { QuoteLink } from '@/components/forms/QuoteLink';
import { Logo } from './Logo';
import { MobileNav } from './MobileNav';
import { NavLinks } from './NavLinks';

export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

function HeaderCta({ settings, className }: { settings: Settings; className: string }) {
  const s = settings.site;
  if (!s.headerCtaLabel) return null;
  return !s.headerCtaHref || s.headerCtaHref === '/devis' ? (
    <QuoteLink className={className}>{s.headerCtaLabel}</QuoteLink>
  ) : (
    <Link href={safeHref(s.headerCtaHref)} className={className}>
      {s.headerCtaLabel}
    </Link>
  );
}

export function Header({ settings, items }: { settings: Settings; items: NavItem[] }) {
  const s = settings.site;
  const phone = settings.contact.phone;
  return (
    <>
      <a
        href="#contenu"
        className="sr-only z-[60] rounded-md bg-(--s-signal) px-4 py-3 font-bold text-(--s-ink) focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Aller au contenu
      </a>
      {s.announcement && (
        <p className="bg-(--s-ink) px-4 py-2 text-center text-[0.9rem] text-[#d5dcdc]">{s.announcement}</p>
      )}
      <header className="sticky top-0 z-40 border-b border-(--s-line) bg-white">
        <div className="s-container flex h-[68px] items-center gap-4 lg:h-[76px]">
          <Logo settings={settings} />
          {items.length > 0 && (
            <nav aria-label="Menu principal" className="ml-3 hidden h-full lg:block xl:ml-6">
              <NavLinks items={items} />
            </nav>
          )}
          <div className="ml-auto flex flex-none items-center gap-2 sm:gap-3">
            {phone && (
              <a href={telHref(phone)} className="hidden flex-col items-end leading-tight xl:flex">
                <span className="text-[0.8rem] text-(--s-muted)">{settings.contact.openingHours || 'Par téléphone'}</span>
                <span className="font-bold text-(--s-ink) tabular-nums">{phone}</span>
              </a>
            )}
            {s.callbackLabel && (
              <button type="button" data-open-callback="" className="s-btn s-btn--ghost s-btn--sm hidden whitespace-nowrap md:inline-flex lg:hidden xl:inline-flex">
                {s.callbackLabel}
              </button>
            )}
            <HeaderCta settings={settings} className="s-btn s-btn--primary s-btn--sm px-3 whitespace-nowrap sm:px-4" />
            <MobileNav items={items} phone={phone} callbackLabel={s.callbackLabel} />
          </div>
        </div>
      </header>
    </>
  );
}
