import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { clientFiles } from '@/lib/db/schema';
import { getCurrentUser } from '@/lib/auth/session';
import { hasEc } from '@/lib/espace-client/server';
import { fileResponse, readFileContent } from '@/lib/espace-client/storage';

/** Fichier privé consulté depuis le back-office (droit « Espace client : consultation »). */
export const dynamic = 'force-dynamic';

export async function GET(req: Request, ctx: RouteContext<'/admin/espace-client/fichiers/[id]'>) {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  if (!user || !(await hasEc(user, 'ec:read'))) return new Response('Non autorisé.', { status: 401 });
  if (!z.uuid().safeParse(id).success) return new Response('Introuvable.', { status: 404 });
  const [file] = await db.select().from(clientFiles).where(eq(clientFiles.id, id));
  if (!file) return new Response('Introuvable.', { status: 404 });
  const data = await readFileContent(file);
  if (!data) return new Response('Contenu indisponible.', { status: 404 });
  return fileResponse(file, data, new URL(req.url).searchParams.has('telecharger'));
}
