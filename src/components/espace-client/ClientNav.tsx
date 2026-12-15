'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  { href: '/espace-client', label: 'Tableau de bord' },
  { href: '/espace-client/sinistres/nouveau', label: 'Déclarer un sinistre' },
  { href: '/espace-client/sinistres', label: 'Mes sinistres' },
  { href: '/espace-client/echanges', label: 'Mes échanges' },
  { href: '/espace-client/assistance', label: 'Assistance' },
  { href: '/espace-client/contrats', label: 'Mes contrats' },
  { href: '/espace-client/attestations', label: 'Mes attestations' },
  { href: '/espace-client/documents', label: 'Mes documents' },
  { href: '/espace-client/notifications', label: 'Mes notifications' },
  { href: '/espace-client/compte', label: 'Mon compte' },
];

export function ClientNav({ unread, assistance = false }: { unread: number; assistance?: boolean }) {
  const pathname = usePathname();
  const links = LINKS.filter((l) => assistance || l.href !== '/espace-client/assistance');
  const active = links.filter((l) => pathname === l.href || (l.href !== '/espace-client' && pathname.startsWith(`${l.href}/`))).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label="Espace client" className="-mx-1 overflow-x-auto lg:mx-0 lg:overflow-visible">
      <ul className="flex min-w-max gap-1 px-1 lg:min-w-0 lg:flex-col lg:px-0">
        {links.map((l) => (
          <li key={l.href}>
            <Link
              href={l.href}
              aria-current={l.href === active ? 'page' : undefined}
              className="flex items-center justify-between gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-sm font-semibold text-navy hover:bg-sky aria-[current=page]:border-navy aria-[current=page]:bg-navy aria-[current=page]:text-white lg:rounded-xl lg:px-4 lg:py-2.5"
            >
              {l.label}
              {l.href === '/espace-client/notifications' && unread > 0 && (
                <span className="rounded-full bg-brand px-2 text-xs text-white" aria-label={`${unread} non lue${unread > 1 ? 's' : ''}`}>
                  {unread}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
