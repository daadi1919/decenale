import 'server-only';
/**
 * Stockage privé des fichiers de l'espace client. Jamais d'URL publique : les fichiers sont
 * servis par des routes qui vérifient les droits (client propriétaire ou droit du back-office).
 *
 * - « blob-private » : store Vercel Blob en accès privé, si BLOB_PRIVATE_READ_WRITE_TOKEN est
 *   défini (le store existant du site est public et n'est donc pas utilisé pour ces fichiers) ;
 * - « database » : sinon, contenu stocké en base (table client_file_blobs), sans service tiers.
 */
import { createHash, randomUUID } from 'node:crypto';
import { del, get, put } from '@vercel/blob';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { clientFileBlobs, clientFiles, type ClientFile } from '@/lib/db/schema';

export type StorageDriver = 'blob-private' | 'database';

export function storageDriver(): StorageDriver {
  return process.env.BLOB_PRIVATE_READ_WRITE_TOKEN ? 'blob-private' : 'database';
}

export type NewFile = Omit<typeof clientFiles.$inferInsert, 'id' | 'sha256' | 'storage' | 'pathname' | 'size' | 'createdAt'>;

export async function storeFile(meta: NewFile, data: Buffer): Promise<ClientFile> {
  const id = randomUUID();
  const sha256 = createHash('sha256').update(data).digest('hex');
  const driver = storageDriver();
  let pathname: string | null = null;
  if (driver === 'blob-private') {
    const blob = await put(`espace-client/${id}/${meta.filename}`, data, {
      access: 'private',
      token: process.env.BLOB_PRIVATE_READ_WRITE_TOKEN,
      contentType: meta.contentType,
      addRandomSuffix: true,
    });
    pathname = blob.pathname;
  }
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx.insert(clientFiles).values({ ...meta, id, sha256, storage: driver, pathname, size: data.length }).returning();
      if (driver === 'database') await tx.insert(clientFileBlobs).values({ fileId: id, data });
      return row!;
    });
  } catch (err) {
    if (pathname) await del(pathname, { token: process.env.BLOB_PRIVATE_READ_WRITE_TOKEN }).catch(() => undefined);
    throw err;
  }
}

export async function readFileContent(file: ClientFile): Promise<Buffer | null> {
  if (file.storage === 'database') {
    const [row] = await db.select({ data: clientFileBlobs.data }).from(clientFileBlobs).where(eq(clientFileBlobs.fileId, file.id));
    return row?.data ?? null;
  }
  if (!file.pathname || !process.env.BLOB_PRIVATE_READ_WRITE_TOKEN) return null;
  const res = await get(file.pathname, { access: 'private', token: process.env.BLOB_PRIVATE_READ_WRITE_TOKEN });
  if (!res || res.statusCode !== 200 || !res.stream) return null;
  return Buffer.from(await new Response(res.stream).arrayBuffer());
}

/** Suppression définitive (pièce retirée par le client avant validation). */
export async function deleteFilePermanently(file: ClientFile) {
  if (file.storage === 'blob-private' && file.pathname && process.env.BLOB_PRIVATE_READ_WRITE_TOKEN) {
    await del(file.pathname, { token: process.env.BLOB_PRIVATE_READ_WRITE_TOKEN }).catch(() => undefined);
  }
  await db.delete(clientFiles).where(eq(clientFiles.id, file.id));
}

/** Réponse HTTP d'un fichier privé (jamais mise en cache par le CDN). */
export function fileResponse(file: ClientFile, data: Buffer, download: boolean): Response {
  const inline = !download && (file.contentType.startsWith('image/') || file.contentType === 'application/pdf');
  return new Response(new Uint8Array(data), {
    headers: {
      'Content-Type': file.contentType,
      'Content-Length': String(data.length),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
    },
  });
}
