/**
 * Destination après connexion à l'administration : uniquement un chemin interne de /admin
 * (jamais une autre origine, ni « // », ni la page de connexion elle-même).
 */
export function safeAdminNext(value: unknown): string {
  if (typeof value !== 'string' || value.length > 300) return '/admin';
  if (!value.startsWith('/admin/') && value !== '/admin') return '/admin';
  if (value.startsWith('//') || value.includes('\\') || /[\u0000-\u001f]/.test(value) || value.startsWith('/admin/login')) return '/admin';
  try {
    const u = new URL(value, 'http://interne.invalid');
    if (u.origin !== 'http://interne.invalid') return '/admin';
    // Vérification refaite après normalisation (« /admin/../x » devient « /x »).
    if ((u.pathname !== '/admin' && !u.pathname.startsWith('/admin/')) || u.pathname.startsWith('/admin/login')) return '/admin';
    return `${u.pathname}${u.search}`;
  } catch {
    return '/admin';
  }
}
