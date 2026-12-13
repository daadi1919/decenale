'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

export interface NavLink {
  href: string;
  label: string;
  group: string;
}

export function AdminNav({ links, user, logout }: { links: NavLink[]; user: { name: string; roleLabel: string }; logout: () => Promise<void> }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  const groups = [...new Set(links.map((l) => l.group))];
  const active = (href: string) => (href === '/admin' ? pathname === '/admin' : pathname.startsWith(href));

  const nav = (
    <nav aria-label="Administration" className="grid gap-5">
      {groups.map((g) => (
        <div key={g}>
          <p className="mb-1 px-3 text-[0.7rem] font-bold tracking-wider text-[#9fb4cf] uppercase">{g}</p>
          <ul className="grid gap-0.5">
            {links
              .filter((l) => l.group === g)
              .map((l) => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    aria-current={active(l.href) ? 'page' : undefined}
                    className="block rounded-lg px-3 py-2 text-sm font-semibold text-[#dbe7f3] hover:bg-white/10 aria-[current=page]:bg-white aria-[current=page]:text-navy"
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </nav>
  );

  const footer = (
    <div className="mt-6 border-t border-white/15 pt-4 text-sm text-[#dbe7f3]">
      <p className="font-bold text-white">{user.name}</p>
      <p className="text-xs text-[#9fb4cf]">{user.roleLabel}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <Link href="/admin/compte" className="underline">Mon compte</Link>
        <Link href="/" target="_blank" className="underline">Voir le site</Link>
        <form action={logout}>
          <button type="submit" className="cursor-pointer underline">Déconnexion</button>
        </form>
      </div>
    </div>
  );

  return (
    <>
      <div className="sticky top-0 z-30 flex items-center justify-between bg-navy px-4 py-3 text-white lg:hidden">
        <span className="font-display font-black">Administration</span>
        <button type="button" className="cursor-pointer rounded-lg border border-white/30 px-3 py-1.5 text-sm font-bold" aria-expanded={open} aria-controls="admin-drawer" onClick={() => setOpen((o) => !o)}>
          {open ? 'Fermer' : 'Menu'}
        </button>
      </div>
      <div id="admin-drawer" hidden={!open} className="fixed inset-0 top-[52px] z-20 overflow-auto bg-navy p-4 lg:hidden">
        {nav}
        {footer}
      </div>
      <aside className="sticky top-0 hidden h-dvh w-64 flex-none flex-col overflow-auto bg-navy p-4 lg:flex">
        <Link href="/admin" className="mb-6 px-3 font-display text-lg font-black text-white">Administration</Link>
        <div className="flex-1">{nav}</div>
        {footer}
      </aside>
    </>
  );
}
