/**
 * Configuration centralisée du menu latéral de l'administration (fichier pur, testable).
 * Pour ajouter une entrée : une catégorie, un lien ou un sous-lien avec son icône, son droit
 * et son ordre. Les droits sont vérifiés côté serveur (layout) avant l'envoi au navigateur ;
 * chaque page contrôle en plus ses propres droits.
 */
import type { Permission } from '@/lib/auth/permissions';
import type { VeillePermission } from '@/lib/veille/permissions';
import type { EcPermission } from '@/lib/espace-client/config';

export type MenuIcon =
  | 'dashboard'
  | 'inbox'
  | 'users'
  | 'radar'
  | 'file'
  | 'shield'
  | 'briefcase'
  | 'folder'
  | 'book'
  | 'help'
  | 'star'
  | 'image'
  | 'menu'
  | 'form'
  | 'redirect'
  | 'settings'
  | 'user';

/** Droit requis : du back-office, du module de veille ou de l'espace client. */
export type MenuPermission = { core: Permission } | { veille: VeillePermission } | { ec: EcPermission };

export interface MenuLink {
  id: string;
  href: string;
  label: string;
  icon?: MenuIcon;
  permission?: MenuPermission;
  order: number;
  children?: MenuLink[];
}

export interface MenuCategory {
  id: string;
  label: string;
  order: number;
  links: MenuLink[];
}

export const ADMIN_MENU: MenuCategory[] = [
  {
    id: 'suivi',
    label: 'Suivi',
    order: 10,
    links: [
      { id: 'dashboard', href: '/admin', label: 'Tableau de bord', icon: 'dashboard', order: 10 },
      { id: 'demandes', href: '/admin/demandes', label: 'Demandes', icon: 'inbox', permission: { core: 'leads:read' }, order: 20 },
      { id: 'espace-client', href: '/admin/espace-client', label: 'Espace client', icon: 'users', permission: { ec: 'ec:read' }, order: 30 },
      { id: 'veille', href: '/admin/veille', label: 'Veille et prospection', icon: 'radar', permission: { veille: 'veille:read' }, order: 40 },
    ],
  },
  {
    id: 'contenus',
    label: 'Contenus',
    order: 20,
    links: [
      { id: 'pages', href: '/admin/pages', label: 'Pages', icon: 'file', permission: { core: 'content:write' }, order: 10 },
      { id: 'offres', href: '/admin/offres', label: 'Offres d’assurance', icon: 'shield', permission: { core: 'content:write' }, order: 20 },
      { id: 'metiers', href: '/admin/metiers', label: 'Métiers', icon: 'briefcase', permission: { core: 'content:write' }, order: 30 },
      { id: 'categories', href: '/admin/categories', label: 'Catégories de métiers', icon: 'folder', permission: { core: 'content:write' }, order: 40 },
      { id: 'guides', href: '/admin/guides', label: 'Guides', icon: 'book', permission: { core: 'content:write' }, order: 50 },
      { id: 'faq', href: '/admin/faq', label: 'FAQ', icon: 'help', permission: { core: 'content:write' }, order: 60 },
      { id: 'temoignages', href: '/admin/temoignages', label: 'Témoignages', icon: 'star', permission: { core: 'content:write' }, order: 70 },
      { id: 'medias', href: '/admin/medias', label: 'Médias', icon: 'image', permission: { core: 'media:write' }, order: 80 },
    ],
  },
  {
    id: 'site',
    label: 'Site',
    order: 30,
    links: [
      { id: 'navigation', href: '/admin/navigation', label: 'Menus', icon: 'menu', permission: { core: 'content:write' }, order: 10 },
      { id: 'formulaires', href: '/admin/formulaires', label: 'Formulaires', icon: 'form', permission: { core: 'forms:write' }, order: 20 },
      { id: 'redirections', href: '/admin/redirections', label: 'Redirections', icon: 'redirect', permission: { core: 'redirects:write' }, order: 30 },
      { id: 'parametres', href: '/admin/parametres', label: 'Paramètres', icon: 'settings', permission: { core: 'settings:write' }, order: 40 },
      { id: 'utilisateurs', href: '/admin/utilisateurs', label: 'Utilisateurs', icon: 'user', permission: { core: 'users:manage' }, order: 50 },
    ],
  },
];

/** Menu résolu (droits appliqués) envoyé au composant : uniquement des données sérialisables. */
export interface ResolvedLink {
  id: string;
  href: string;
  label: string;
  icon?: MenuIcon;
  children: ResolvedLink[];
}
export interface ResolvedCategory {
  id: string;
  label: string;
  links: ResolvedLink[];
}

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;

/** Filtre par droits, trie par ordre et retire les catégories vides. */
export function resolveMenu(menu: MenuCategory[], allowed: (p: MenuPermission) => boolean): ResolvedCategory[] {
  const link = (l: MenuLink): ResolvedLink | null =>
    l.permission && !allowed(l.permission)
      ? null
      : {
          id: l.id,
          href: l.href,
          label: l.label,
          icon: l.icon,
          children: (l.children ?? [])
            .slice()
            .sort(byOrder)
            .map(link)
            .filter((x): x is ResolvedLink => x !== null),
        };
  return menu
    .slice()
    .sort(byOrder)
    .map((c) => ({
      id: c.id,
      label: c.label,
      links: c.links
        .slice()
        .sort(byOrder)
        .map(link)
        .filter((x): x is ResolvedLink => x !== null),
    }))
    .filter((c) => c.links.length > 0);
}

/** Toutes les permissions citées par le menu (pour les résoudre une seule fois côté serveur). */
export function menuPermissions(menu: MenuCategory[]): MenuPermission[] {
  const out: MenuPermission[] = [];
  const walk = (l: MenuLink) => {
    if (l.permission) out.push(l.permission);
    l.children?.forEach(walk);
  };
  menu.forEach((c) => c.links.forEach(walk));
  return out;
}

export const permissionKey = (p: MenuPermission) => ('core' in p ? `core:${p.core}` : 'veille' in p ? `veille:${p.veille}` : `ec:${p.ec}`);

/** Lien actif : correspondance exacte pour le tableau de bord, sinon préfixe de chemin. */
export function isActiveHref(pathname: string, href: string): boolean {
  if (href === '/admin') return pathname === '/admin';
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Catégorie contenant la page consultée (lien le plus spécifique). */
export function activeCategoryId(menu: ResolvedCategory[], pathname: string): string | null {
  let bestId: string | null = null;
  let bestLen = -1;
  const visit = (catId: string, l: ResolvedLink) => {
    if (isActiveHref(pathname, l.href) && l.href.length > bestLen) {
      bestId = catId;
      bestLen = l.href.length;
    }
    l.children.forEach((c) => visit(catId, c));
  };
  menu.forEach((c) => c.links.forEach((l) => visit(c.id, l)));
  return bestId;
}

/** Cookie de préférence (non sensible) : identifiants des catégories ouvertes, séparés par « | ». */
export const MENU_COOKIE = 'admin_nav_open';
export function parseOpenCookie(v: string | undefined | null): string[] | null {
  if (v === undefined || v === null) return null;
  return v
    .split(/[|,]/)
    .map((s) => s.trim())
    .filter((s) => /^[a-z0-9-]{1,40}$/.test(s))
    .slice(0, 30);
}
