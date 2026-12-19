/**
 * Configuration centralisée du menu latéral de l'administration (fichier pur, testable).
 * Pour ajouter une entrée : une catégorie, un lien ou un sous-lien avec son icône, son droit
 * et son ordre. Les droits sont vérifiés côté serveur (layout) avant l'envoi au navigateur ;
 * chaque page contrôle en plus ses propres droits.
 */
import type { Permission } from '@/lib/auth/permissions';
import type { VeillePermission } from '@/lib/veille/permissions';
import type { EcPermission } from '@/lib/espace-client/config';
import type { ChatPermission } from '@/lib/assistance/config';
import type { MailPermission } from '@/lib/emailing/config';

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
  | 'user'
  | 'chat'
  | 'chart'
  | 'bulb'
  | 'flow'
  | 'list'
  | 'mail'
  | 'send'
  | 'upload'
  | 'ban'
  | 'history';

/** Droit requis : du back-office, du module de veille, de l'espace client, de l'assistance ou de l'emailing. */
export type MenuPermission = { core: Permission } | { veille: VeillePermission } | { ec: EcPermission } | { chat: ChatPermission } | { mail: MailPermission };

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
    id: 'assistance',
    label: 'Chatbot & Assistance',
    order: 15,
    links: [
      { id: 'chat-dashboard', href: '/admin/assistance', label: 'Vue d’ensemble', icon: 'chat', permission: { chat: 'chat:read' }, order: 10 },
      { id: 'chat-conversations', href: '/admin/assistance/conversations', label: 'Conversations', icon: 'inbox', permission: { chat: 'chat:read' }, order: 20 },
      { id: 'chat-connaissances', href: '/admin/assistance/connaissances', label: 'Base de connaissances', icon: 'book', permission: { chat: 'chat:knowledge' }, order: 30 },
      { id: 'chat-scenarios', href: '/admin/assistance/scenarios', label: 'Scénarios', icon: 'flow', permission: { chat: 'chat:scenarios' }, order: 40 },
      { id: 'chat-apprentissage', href: '/admin/assistance/apprentissage', label: 'Apprentissage', icon: 'bulb', permission: { chat: 'chat:knowledge' }, order: 50 },
      { id: 'chat-equipe', href: '/admin/assistance/equipe', label: 'Équipe et affectation', icon: 'users', permission: { chat: 'chat:supervise' }, order: 60 },
      { id: 'chat-modeles', href: '/admin/assistance/modeles', label: 'Modèles et réponses types', icon: 'form', permission: { chat: 'chat:settings' }, order: 70 },
      { id: 'chat-statistiques', href: '/admin/assistance/statistiques', label: 'Statistiques', icon: 'chart', permission: { chat: 'chat:stats' }, order: 80 },
      { id: 'chat-journal', href: '/admin/assistance/journal', label: 'Journal', icon: 'list', permission: { chat: 'chat:logs' }, order: 90 },
      { id: 'chat-parametres', href: '/admin/assistance/parametres', label: 'Paramètres', icon: 'settings', permission: { chat: 'chat:settings' }, order: 100 },
    ],
  },
  {
    id: 'emailing',
    label: 'Emailing & Prospection',
    order: 17,
    links: [
      { id: 'mail-dashboard', href: '/admin/emailing', label: 'Tableau de bord', icon: 'dashboard', permission: { mail: 'mail:read' }, order: 10 },
      { id: 'mail-contacts', href: '/admin/emailing/contacts', label: 'Contacts', icon: 'users', permission: { mail: 'mail:contacts' }, order: 20 },
      { id: 'mail-listes', href: '/admin/emailing/listes', label: 'Listes de contacts', icon: 'list', permission: { mail: 'mail:contacts' }, order: 30 },
      { id: 'mail-imports', href: '/admin/emailing/importations', label: 'Importations', icon: 'upload', permission: { mail: 'mail:contacts' }, order: 40 },
      { id: 'mail-campagnes', href: '/admin/emailing/campagnes', label: 'Campagnes', icon: 'send', permission: { mail: 'mail:read' }, order: 50 },
      { id: 'mail-modeles', href: '/admin/emailing/modeles', label: 'Modèles d’e-mails', icon: 'mail', permission: { mail: 'mail:templates' }, order: 60 },
      { id: 'mail-historique', href: '/admin/emailing/historique', label: 'Historique des envois', icon: 'history', permission: { mail: 'mail:read' }, order: 70 },
      { id: 'mail-exclusions', href: '/admin/emailing/exclusions', label: 'Liste d’exclusion', icon: 'ban', permission: { mail: 'mail:suppressions' }, order: 80 },
      { id: 'mail-configuration', href: '/admin/emailing/configuration', label: 'Configuration', icon: 'settings', permission: { mail: 'mail:settings' }, order: 90 },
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
  /** Compteur affiché à côté du lien (éléments en attente). */
  badge?: number;
  children: ResolvedLink[];
}
export interface ResolvedCategory {
  id: string;
  label: string;
  links: ResolvedLink[];
}

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;

/** Filtre par droits, trie par ordre et retire les catégories vides. */
export function resolveMenu(menu: MenuCategory[], allowed: (p: MenuPermission) => boolean, badges: Record<string, number> = {}): ResolvedCategory[] {
  const link = (l: MenuLink): ResolvedLink | null =>
    l.permission && !allowed(l.permission)
      ? null
      : {
          id: l.id,
          href: l.href,
          label: l.label,
          icon: l.icon,
          ...(badges[l.id] ? { badge: badges[l.id] } : {}),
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

export const permissionKey = (p: MenuPermission) =>
  'core' in p ? `core:${p.core}` : 'veille' in p ? `veille:${p.veille}` : 'ec' in p ? `ec:${p.ec}` : 'chat' in p ? `chat:${p.chat}` : `mail:${p.mail}`;

/** Lien actif : correspondance exacte pour le tableau de bord, sinon préfixe de chemin. */
export function isActiveHref(pathname: string, href: string): boolean {
  if (href === '/admin') return pathname === '/admin';
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Lien le plus spécifique correspondant à la page consultée (un seul lien marqué actif). */
export function activeHref(menu: ResolvedCategory[], pathname: string): string | null {
  let best: string | null = null;
  let bestLen = -1;
  const visit = (l: ResolvedLink) => {
    if (isActiveHref(pathname, l.href) && l.href.length > bestLen) {
      best = l.href;
      bestLen = l.href.length;
    }
    l.children.forEach(visit);
  };
  menu.forEach((c) => c.links.forEach(visit));
  return best;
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
