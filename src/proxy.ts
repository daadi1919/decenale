import { NextResponse, type NextRequest } from 'next/server';

/**
 * Contrôle optimiste : sans cookie de session, l'administration redirige vers la connexion.
 * La vérification réelle (session en base, rôle, permissions) est faite côté serveur
 * dans chaque layout, page et Server Action (voir src/lib/auth/session.ts).
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === '/admin/login') return NextResponse.next();
  if (!req.cookies.has('md_session')) {
    return NextResponse.redirect(new URL('/admin/login', req.url));
  }
  return NextResponse.next();
}

export const config = { matcher: ['/admin', '/admin/:path*'] };
