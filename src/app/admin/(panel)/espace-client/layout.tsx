import { hasEc, requireEc } from '@/lib/espace-client/server';
import type { EcPermission } from '@/lib/espace-client/config';
import { VeilleSubNav } from '@/components/admin/veille/parts';

const SECTIONS: { href: string; label: string; permission: EcPermission | 'admin' }[] = [
  { href: '/admin/espace-client', label: 'Tableau de bord', permission: 'ec:read' },
  { href: '/admin/espace-client/clients', label: 'Clients', permission: 'ec:read' },
  { href: '/admin/espace-client/entreprises', label: 'Entreprises assurées', permission: 'ec:read' },
  { href: '/admin/espace-client/contrats', label: 'Contrats', permission: 'ec:read' },
  { href: '/admin/espace-client/sinistres', label: 'Sinistres', permission: 'ec:read' },
  { href: '/admin/espace-client/questionnaires', label: 'Questionnaires', permission: 'ec:questionnaires' },
  { href: '/admin/espace-client/partenaires', label: 'Partenaires et API', permission: 'ec:partners' },
  { href: '/admin/espace-client/notifications', label: 'Notifications', permission: 'ec:notifications' },
  { href: '/admin/espace-client/journaux', label: 'Journaux', permission: 'ec:logs' },
  { href: '/admin/espace-client/parametres', label: 'Paramètres', permission: 'admin' },
];

export default async function EspaceClientAdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireEc('ec:read');
  const links = [];
  for (const s of SECTIONS) {
    const allowed = s.permission === 'admin' ? user.role === 'admin' : await hasEc(user, s.permission);
    if (allowed) links.push({ href: s.href, label: s.label });
  }
  return (
    <>
      <VeilleSubNav links={links} label="Espace client" />
      {children}
    </>
  );
}
