'use client';

import Link from 'next/link';
import { safeHref } from '@/lib/security/safe-href';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { NavItem } from '@/lib/content/nav-types';

/** Menu mobile : panneau plein écran sous l'en-tête, fermeture par Échap, focus géré. */
export function MobileNav({ items, phone, callbackLabel }: { items: NavItem[]; phone?: string; callbackLabel?: string }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = 'hidden';
    panel.current?.querySelector<HTMLElement>('a,button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  if (!items.length) return null;
  return (
    <div className="lg:hidden">
      <button
        ref={button}
        type="button"
        className="grid size-11 cursor-pointer place-items-center rounded-md border border-(--s-line) text-(--s-ink)"
        aria-expanded={open}
        aria-controls="menu-mobile"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="sr-only">{open ? 'Fermer le menu' : 'Ouvrir le menu'}</span>
        <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h10" />}
        </svg>
      </button>
      <nav
        ref={panel}
        id="menu-mobile"
        hidden={!open}
        aria-label="Menu principal"
        className="fixed inset-x-0 top-[68px] bottom-0 z-40 overflow-y-auto border-t border-(--s-line) bg-white"
      >
        <ul className="s-container py-2">
          {items.map((it) => {
            const href = safeHref(it.href);
            return (
              <li key={it.href + it.label} className="border-b border-(--s-line)">
                <Link
                  href={href}
                  aria-current={pathname === href ? 'page' : undefined}
                  className="flex min-h-[60px] items-center justify-between text-[1.25rem] font-bold text-(--s-ink) aria-[current=page]:underline aria-[current=page]:decoration-(--s-signal) aria-[current=page]:decoration-[3px] aria-[current=page]:underline-offset-8"
                >
                  {it.label}
                  <svg viewBox="0 0 24 24" className="size-5 text-(--s-line-strong)" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </Link>
              </li>
            );
          })}
        </ul>
        {(phone || callbackLabel) && (
          <div className="s-container grid gap-3 pt-4 pb-28">
            {callbackLabel && (
              <button type="button" data-open-callback="" className="s-btn s-btn--ghost w-full" onClick={() => setOpen(false)}>
                {callbackLabel}
              </button>
            )}
            {phone && (
              <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="s-btn s-btn--ghost w-full tabular-nums">
                Appeler le {phone}
              </a>
            )}
          </div>
        )}
      </nav>
    </div>
  );
}
