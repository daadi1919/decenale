import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { clientFiles } from '@/lib/db/schema';
import { getCurrentClient } from '@/lib/espace-client/client-auth';
import { clientCompanyIds } from '@/lib/espace-client/claims';
import { fileResponse, readFileContent } from '@/lib/espace-client/storage';

/** Fichier privé du client connecté : uniquement les siens ou ceux de ses entreprises, visibles. */
export const dynamic = 'force-dynamic';

export async function GET(req: Request, ctx: RouteContext<'/espace-client/fichiers/[id]'>) {
  const { id } = await ctx.params;
  const me = await getCurrentClient();
  if (!me) return new Response('Non autorisé.', { status: 401 });
  if (!z.uuid().safeParse(id).success) return new Response('Introuvable.', { status: 404 });
  const companies = await clientCompanyIds(me.id);
  const owner = companies.length ? or(eq(clientFiles.clientId, me.id), inArray(clientFiles.companyId, companies)) : eq(clientFiles.clientId, me.id);
  const [file] = await db.select().from(clientFiles).where(and(eq(clientFiles.id, id), eq(clientFiles.visibleToClient, true), isNull(clientFiles.deletedAt), owner));
  if (!file) return new Response('Introuvable.', { status: 404 });
  const data = await readFileContent(file);
  if (!data) return new Response('Contenu indisponible.', { status: 404 });
  return fileResponse(file, data, new URL(req.url).searchParams.has('telecharger'));
}
