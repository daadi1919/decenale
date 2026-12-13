import 'server-only';
import { after } from 'next/server';
import { notFound, permanentRedirect, redirect } from 'next/navigation';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { redirects } from '@/lib/db/schema';
import { getRedirect } from './queries';

/** Contenu introuvable : applique une redirection administrée si elle existe, sinon 404. */
export async function redirectOrNotFound(path: string): Promise<never> {
  const r = await getRedirect(path);
  if (r) {
    after(async () => {
      await db.update(redirects).set({ hits: sql`${redirects.hits} + 1` }).where(eq(redirects.source, path));
    });
    if (r.permanent) permanentRedirect(r.destination);
    redirect(r.destination);
  }
  notFound();
}
