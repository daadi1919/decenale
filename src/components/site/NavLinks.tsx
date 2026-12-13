'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { safeHref } from '@/lib/security/safe-href';
import type { NavItem } from '@/lib/content/nav-types';

const isCurrent = (pathname: string, href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`));

/** Liens du menu principal (ordinateur) avec indication de la rubrique en cours. */
export function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  return (
    <ul className="flex h-full items-stretch gap-1">
      {items.map((it) => {
        const href = safeHref(it.href);
        return (
          <li key={it.href + it.label} className="flex">
            <Link
              href={href}
              aria-current={isCurrent(pathname, href) ? 'page' : undefined}
              className="relative flex items-center px-2.5 font-semibold whitespace-nowrap xl:px-3 text-(--s-ink-2) after:absolute after:inset-x-3 after:bottom-0 after:h-[3px] after:bg-transparent hover:text-(--s-ink) hover:after:bg-(--s-line-strong) aria-[current=page]:text-(--s-ink) aria-[current=page]:after:bg-(--s-signal)"
            >
              {it.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
