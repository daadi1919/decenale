/**
 * Droits du module de veille. Les rôles existants (admin, editor, sales) sont conservés :
 * l'administrateur dispose de tous les droits ; les droits des autres rôles sont attribués
 * depuis « Paramètres de la veille » (aucun droit accordé par défaut).
 */
import type { Role } from '@/lib/db/schema';

export const VEILLE_PERMISSIONS = [
  { value: 'veille:read', label: 'Consulter les entreprises, événements et le tableau de bord' },
  { value: 'veille:naf', label: 'Configurer les codes NAF' },
  { value: 'veille:groups', label: 'Gérer les groupes' },
  { value: 'veille:campaigns', label: 'Gérer les campagnes' },
  { value: 'veille:sources', label: 'Configurer les sources et API' },
  { value: 'veille:run', label: 'Lancer les collectes, enrichissements et tâches' },
  { value: 'veille:companies', label: 'Modifier les fiches (coordonnées, notes, fusion)' },
  { value: 'veille:opportunities', label: 'Gérer les opportunités' },
  { value: 'veille:scoring', label: 'Configurer la qualification (critères, seuils, priorités, statuts)' },
  { value: 'veille:export', label: 'Exporter' },
  { value: 'veille:transfer', label: 'Transférer les prospects vers les demandes' },
  { value: 'veille:stats', label: 'Consulter les statistiques' },
  { value: 'veille:logs', label: 'Consulter les journaux d’exécution' },
] as const;

export type VeillePermission = (typeof VEILLE_PERMISSIONS)[number]['value'];
export const VEILLE_PERMISSION_VALUES = VEILLE_PERMISSIONS.map((p) => p.value) as [VeillePermission, ...VeillePermission[]];

export type VeilleRolePermissions = Partial<Record<Exclude<Role, 'admin'>, VeillePermission[]>>;

export function canVeille(role: Role, permission: VeillePermission, grants: VeilleRolePermissions): boolean {
  if (role === 'admin') return true;
  return (grants[role] ?? []).includes(permission);
}
