import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { chatMessages, clientFiles } from '@/lib/db/schema';
import { getCurrentUser } from '@/lib/auth/session';
import { hasChat } from '@/lib/assistance/server';
import { fileResponse, readFileContent } from '@/lib/espace-client/storage';

/** Pièce jointe d'une conversation, consultée depuis l'administration (droit « assistance : consultation »). */
export const dynamic = 'force-dynamic';

export async function GET(req: Request, ctx: RouteContext<'/admin/assistance/fichiers/[id]'>) {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  if (!user || !(await hasChat(user, 'chat:read'))) return new Response('Non autorisé.', { status: 401 });
  if (!z.uuid().safeParse(id).success) return new Response('Introuvable.', { status: 404 });
  const [row] = await db
    .select({ file: clientFiles })
    .from(chatMessages)
    .innerJoin(clientFiles, eq(clientFiles.id, chatMessages.fileId))
    .where(and(eq(chatMessages.fileId, id)))
    .limit(1);
  if (!row) return new Response('Introuvable.', { status: 404 });
  const data = await readFileContent(row.file);
  if (!data) return new Response('Contenu indisponible.', { status: 404 });
  return fileResponse(row.file, data, new URL(req.url).searchParams.has('telecharger'));
}
