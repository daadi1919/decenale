import type { Metadata } from 'next';
import { requireUser } from '@/lib/auth/session';
import { can, ROLE_LABELS, type Permission } from '@/lib/auth/permissions';
import { logoutAction } from '@/lib/auth/actions';
import { AdminNav, type NavLink } from '@/components/admin/AdminNav';
import { hasVeille } from '@/lib/veille/server';
import { hasEc } from '@/lib/espace-client/server';

export const metadata: Metadata = { title: 'Administration', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const LINKS: (NavLink & { permission?: Permission })[] = [
  { href: '/admin', label: 'Tableau de bord', group: 'Suivi' },
  { href: '/admin/demandes', label: 'Demandes', group: 'Suivi', permission: 'leads:read' },
  { href: '/admin/pages', label: 'Pages', group: 'Contenus', permission: 'content:write' },
  { href: '/admin/offres', label: 'Offres d’assurance', group: 'Contenus', permission: 'content:write' },
  { href: '/admin/metiers', label: 'Métiers', group: 'Contenus', permission: 'content:write' },
  { href: '/admin/categories', label: 'Catégories de métiers', group: 'Contenus', permission: 'content:write' },
  { href: '/admin/guides', label: 'Guides', group: 'Contenus', permission: 'content:write' },
  { href: '/admin/faq', label: 'FAQ', group: 'Contenus', permission: 'content:write' },
  { href: '/admin/temoignages', label: 'Témoignages', group: 'Contenus', permission: 'content:write' },
  { href: '/admin/medias', label: 'Médias', group: 'Contenus', permission: 'media:write' },
  { href: '/admin/navigation', label: 'Menus', group: 'Site', permission: 'content:write' },
  { href: '/admin/formulaires', label: 'Formulaires', group: 'Site', permission: 'forms:write' },
  { href: '/admin/redirections', label: 'Redirections', group: 'Site', permission: 'redirects:write' },
  { href: '/admin/parametres', label: 'Paramètres', group: 'Site', permission: 'settings:write' },
  { href: '/admin/utilisateurs', label: 'Utilisateurs', group: 'Site', permission: 'users:manage' },
];

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const links = LINKS.filter((l) => !l.permission || can(user.role, l.permission)).map(({ href, label, group }) => ({ href, label, group }));
  // Module de veille : droits propres au module, attribués depuis ses paramètres.
  if (await hasVeille(user, 'veille:read')) links.splice(2, 0, { href: '/admin/veille', label: 'Veille et prospection', group: 'Suivi' });
  // Espace client : droits propres au module, attribués depuis ses paramètres.
  if (await hasEc(user, 'ec:read')) links.splice(links.findIndex((l) => l.href === '/admin/demandes') + 1 || 1, 0, { href: '/admin/espace-client', label: 'Espace client', group: 'Suivi' });
  return (
    <div className="min-h-dvh bg-mist lg:flex">
      <AdminNav links={links} user={{ name: user.name, roleLabel: ROLE_LABELS[user.role] }} logout={logoutAction} />
      <div className="min-w-0 flex-1 px-4 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </div>
    </div>
  );
}
