import { requireVeille, hasVeille } from '@/lib/veille/server';
import type { VeillePermission } from '@/lib/veille/permissions';
import { VeilleSubNav } from '@/components/admin/veille/parts';

const SECTIONS: { href: string; label: string; permission: VeillePermission }[] = [
  { href: '/admin/veille', label: 'Tableau de bord', permission: 'veille:read' },
  { href: '/admin/veille/naf', label: 'Codes NAF', permission: 'veille:naf' },
  { href: '/admin/veille/groupes', label: 'Groupes', permission: 'veille:groups' },
  { href: '/admin/veille/campagnes', label: 'Campagnes', permission: 'veille:campaigns' },
  { href: '/admin/veille/entreprises', label: 'Entreprises', permission: 'veille:read' },
  { href: '/admin/veille/evenements', label: 'Événements', permission: 'veille:read' },
  { href: '/admin/veille/enrichissement', label: 'Enrichissement', permission: 'veille:read' },
  { href: '/admin/veille/opportunites', label: 'Opportunités', permission: 'veille:read' },
  { href: '/admin/veille/sources', label: 'Sources et API', permission: 'veille:sources' },
  { href: '/admin/veille/statistiques', label: 'Statistiques', permission: 'veille:stats' },
  { href: '/admin/veille/journaux', label: 'Journaux d’exécution', permission: 'veille:logs' },
  { href: '/admin/veille/parametres', label: 'Paramètres', permission: 'veille:scoring' },
];

export default async function VeilleLayout({ children }: { children: React.ReactNode }) {
  const user = await requireVeille('veille:read');
  const links = [];
  for (const s of SECTIONS) {
    // Les paramètres sont aussi visibles des administrateurs (droits par rôle).
    if (await hasVeille(user, s.permission)) links.push({ href: s.href, label: s.label });
  }
  return (
    <>
      <VeilleSubNav links={links} />
      {children}
    </>
  );
}
