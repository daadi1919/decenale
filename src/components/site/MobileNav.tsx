'use client';

import Link from 'next/link';
import { safeHref } from '@/lib/security/safe-href';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { NavItem } from '@/lib/content/nav-types';

export function MobileNav({ items }: { items: NavItem[] }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!items.length) return null;
  return (
    <div className="lg:hidden">
      <button
        type="button"
        className="grid size-11 cursor-pointer place-items-center rounded-full border border-line text-navy"
        aria-expanded={open}
        aria-controls="mobile-menu"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="sr-only">{open ? 'Fermer le menu' : 'Ouvrir le menu'}</span>
        <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>
      <nav id="mobile-menu" hidden={!open} aria-label="Menu principal" className="absolute inset-x-0 top-full z-40 border-t border-line bg-white shadow-card">
        <ul className="container-site grid py-3">
          {items.map((it) => (
            <li key={it.href + it.label}>
              <Link
                href={safeHref(it.href)}
                aria-current={pathname === it.href ? 'page' : undefined}
                className="block rounded-xl px-3 py-3 font-display text-lg font-bold text-navy hover:bg-mist aria-[current=page]:text-brand"
              >
                {it.label}
              </Link>
            </li>
          ))}
          <li className="md:hidden">
            <Link href="/espace-client" className="block rounded-xl px-3 py-3 font-display text-lg font-bold text-navy hover:bg-mist">
              Espace client
            </Link>
          </li>
        </ul>
      </nav>
    </div>
  );
}
