import type { Role } from '@/lib/db/schema';

export const PERMISSIONS = {
  'leads:read': ['admin', 'sales'],
  'leads:write': ['admin', 'sales'],
  'leads:delete': ['admin'],
  'content:write': ['admin', 'editor'],
  'media:write': ['admin', 'editor'],
  'forms:write': ['admin'],
  'settings:write': ['admin'],
  'redirects:write': ['admin', 'editor'],
  'users:manage': ['admin'],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrateur',
  editor: 'Rédacteur (contenus)',
  sales: 'Commercial (demandes)',
};
