'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { activeCategoryId, activeHref, MENU_COOKIE, type MenuIcon, type ResolvedCategory, type ResolvedLink } from '@/lib/admin/menu';

/** Icônes du menu (traits simples), choisies dans la configuration centralisée. */
const ICONS: Record<MenuIcon, string> = {
  dashboard: 'M4 13h6V4H4v9Zm0 7h6v-5H4v5Zm10 0h6v-9h-6v9Zm0-16v5h6V4h-6Z',
  inbox: 'M4 13h4l2 3h4l2-3h4M4 13l2.5-8h11L20 13v6H4v-6Z',
  users: 'M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM21 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8',
  radar: 'M12 12 19 5M21 12a9 9 0 1 1-9-9M17 12a5 5 0 1 1-5-5M12 12h.01',
  file: 'M14 3H6v18h12V7l-4-4Zm0 0v4h4M9 13h6M9 17h6',
  shield: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z',
  briefcase: 'M4 8h16v11H4V8Zm5 0V5h6v3M4 13h16',
  folder: 'M3 6h6l2 2h10v11H3V6Z',
  book: 'M5 4h10a4 4 0 0 1 4 4v12H9a4 4 0 0 1-4-4V4Zm0 12a4 4 0 0 1 4-4h10',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-11.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01',
  star: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9L12 3Z',
  image: 'M4 5h16v14H4V5Zm0 10 4-4 4 4 3-3 5 5M15 9h.01',
  menu: 'M4 7h16M4 12h16M4 17h16',
  form: 'M6 3h12v18H6V3Zm3 5h6M9 12h6M9 16h4',
  redirect: 'M4 12h13m0 0-4-4m4 4-4 4M20 5v14',
  settings:
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.3l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2.2-1.3L14.3 3h-4l-.4 2.4a7.5 7.5 0 0 0-2.2 1.3l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.6l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2.2 1.3l.4 2.4h4l.4-2.4a7.5 7.5 0 0 0 2.2-1.3l2.4 1 2-3.4-2-1.6c.1-.4.1-.9.1-1.3Z',
  user: 'M20 21v-1a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v1M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  chat: 'M4 5h16v11H9l-5 4V5Zm4 5h8M8 13h5',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.9V16h5v-.2c0-.8.4-1.5 1-1.9A6 6 0 0 0 12 3Z',
  flow: 'M5 4h5v5H5V4Zm9 11h5v5h-5v-5ZM7.5 9v4.5a1.5 1.5 0 0 0 1.5 1.5h5',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  mail: 'M3 6h18v12H3V6Zm0 0 9 7 9-7',
  send: 'M21 3 10 14M21 3l-7 18-4-7-7-4 18-7Z',
  upload: 'M12 16V4m0 0-4 4m4-4 4 4M4 16v4h16v-4',
  ban: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM5.6 5.6l12.8 12.8',
  history: 'M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 7v5l3 2',
};

function Icon({ name }: { name?: MenuIcon }) {
  if (!name) return <span className="size-4 flex-none" aria-hidden="true" />;
  return (
    <svg viewBox="0 0 24 24" className="size-4 flex-none" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

function saveOpen(ids: string[]) {
  // Préférence d'affichage (non sensible), conservée un an, y compris d'une connexion à l'autre.
  document.cookie = `${MENU_COOKIE}=${ids.join('|')}; path=/admin; max-age=31536000; samesite=lax`;
}

export function AdminNav({
  menu,
  initialOpen,
  user,
  logout,
}: {
  menu: ResolvedCategory[];
  /** Catégories ouvertes mémorisées (null : aucune préférence enregistrée). */
  initialOpen: string[] | null;
  user: { name: string; roleLabel: string };
  logout: () => Promise<void>;
}) {
  const pathname = usePathname();
  const [drawer, setDrawer] = useState(false);
  const current = activeCategoryId(menu, pathname);
  const [open, setOpen] = useState<string[]>(() => {
    const base = initialOpen ?? [];
    return current && !base.includes(current) ? [...base, current] : base;
  });
  useEffect(() => setDrawer(false), [pathname]);
  // La catégorie de la page consultée s'ouvre automatiquement.
  useEffect(() => {
    if (!current) return;
    setOpen((o) => {
      if (o.includes(current)) return o;
      const next = [...o, current];
      saveOpen(next);
      return next;
    });
  }, [current]);

  const toggle = (id: string) =>
    setOpen((o) => {
      const next = o.includes(id) ? o.filter((x) => x !== id) : [...o, id];
      saveOpen(next);
      return next;
    });

  const linkClass =
    'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold text-[#dbe7f3] hover:bg-white/10 aria-[current=page]:bg-white aria-[current=page]:text-navy';

  const activeLink = activeHref(menu, pathname);
  const renderLink = (l: ResolvedLink, depth = 0) => (
    <li key={l.id}>
      <Link href={l.href} aria-current={l.href === activeLink ? 'page' : undefined} className={`${linkClass} ${depth ? 'pl-9 text-[0.8rem]' : ''}`}>
        <Icon name={l.icon} />
        <span className="min-w-0 flex-1 truncate">{l.label}</span>
        {l.badge ? (
          <span className="rounded-full bg-brand px-1.5 text-[11px] leading-5 text-white" aria-label={`${l.badge} en attente`}>
            {l.badge > 99 ? '99+' : l.badge}
          </span>
        ) : null}
      </Link>
      {l.children.length > 0 && <ul className="mt-0.5 grid gap-0.5">{l.children.map((c) => renderLink(c, depth + 1))}</ul>}
    </li>
  );

  const nav = (idPrefix: string) => (
    <nav aria-label="Administration" className="grid gap-1">
      {menu.map((c) => {
        const isOpen = open.includes(c.id);
        const panelId = `${idPrefix}-${c.id}`;
        return (
          <div key={c.id}>
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() => toggle(c.id)}
              className="flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-[0.7rem] font-bold tracking-wider text-[#9fb4cf] uppercase hover:bg-white/5 hover:text-white"
            >
              <span>{c.label}</span>
              <span aria-hidden="true" className="grid size-5 place-items-center rounded border border-white/20 text-sm leading-none font-black">
                {isOpen ? '−' : '+'}
              </span>
            </button>
            <ul id={panelId} hidden={!isOpen} className="mb-2 grid gap-0.5">
              {c.links.map((l) => renderLink(l))}
            </ul>
          </div>
        );
      })}
    </nav>
  );

  const footer = (
    <div className="mt-6 border-t border-white/15 pt-4 text-sm text-[#dbe7f3]">
      <p className="font-bold text-white">{user.name}</p>
      <p className="text-xs text-[#9fb4cf]">{user.roleLabel}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <Link href="/admin/compte" className="underline">
          Mon compte
        </Link>
        <Link href="/" target="_blank" className="underline">
          Voir le site
        </Link>
        <form action={logout}>
          <button type="submit" className="cursor-pointer underline">
            Déconnexion
          </button>
        </form>
      </div>
    </div>
  );

  return (
    <>
      <div className="sticky top-0 z-30 flex items-center justify-between bg-navy px-4 py-3 text-white lg:hidden">
        <span className="font-display font-black">Administration</span>
        <button
          type="button"
          className="cursor-pointer rounded-lg border border-white/30 px-3 py-1.5 text-sm font-bold"
          aria-expanded={drawer}
          aria-controls="admin-drawer"
          onClick={() => setDrawer((o) => !o)}
        >
          {drawer ? 'Fermer' : 'Menu'}
        </button>
      </div>
      <div id="admin-drawer" hidden={!drawer} className="fixed inset-0 top-[52px] z-20 overflow-auto bg-navy p-4 lg:hidden">
        {nav('m')}
        {footer}
      </div>
      <aside className="sticky top-0 hidden h-dvh w-64 flex-none flex-col bg-navy p-4 lg:flex">
        <Link href="/admin" className="mb-4 px-3 font-display text-lg font-black text-white">
          Administration
        </Link>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 [scrollbar-width:thin]">{nav('d')}</div>
        {footer}
      </aside>
    </>
  );
}
