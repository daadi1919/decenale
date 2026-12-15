import { NextResponse, type NextRequest } from 'next/server';

/**
 * Contrôle optimiste : sans cookie de session, l'administration (et l'espace client) redirige
 * vers la page de connexion correspondante. La vérification réelle (session en base, rôle,
 * permissions, propriété des données) est faite côté serveur dans chaque layout, page,
 * route et Server Action (voir src/lib/auth/session.ts et src/lib/espace-client/client-auth.ts).
 */
const CLIENT_PUBLIC = ['/espace-client/connexion', '/espace-client/inscription', '/espace-client/mot-de-passe-oublie', '/espace-client/activation/', '/espace-client/verification-email/', '/espace-client/reinitialisation/'];

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === '/espace-client' || pathname.startsWith('/espace-client/')) {
    if (CLIENT_PUBLIC.some((p) => pathname === p || (p.endsWith('/') && pathname.startsWith(p)))) return NextResponse.next();
    if (!req.cookies.has('md_client')) return NextResponse.redirect(new URL('/espace-client/connexion', req.url));
    return NextResponse.next();
  }
  if (pathname === '/admin/login') return NextResponse.next();
  if (!req.cookies.has('md_session')) {
    const login = new URL('/admin/login', req.url);
    // Retour à la page demandée après connexion (chemin interne de /admin uniquement, revérifié au retour).
    if (pathname !== '/admin') login.searchParams.set('next', `${pathname}${req.nextUrl.search}`.slice(0, 300));
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
}

export const config = { matcher: ['/admin', '/admin/:path*', '/espace-client', '/espace-client/:path*'] };
