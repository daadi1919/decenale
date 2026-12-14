import 'server-only';
/**
 * Lectures de l'espace client, toujours limitées au client connecté (et à ses entreprises).
 */
import { and, count, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { claimClientStatuses, claimDocumentRequests, claimMessages, claims, clientFiles, clientNotifications } from '@/lib/db/schema';
import { clientCompanyIds, clientContracts } from './claims';

export async function unreadNotifications(clientId: string): Promise<number> {
  const [r] = await db.select({ n: count() }).from(clientNotifications).where(and(eq(clientNotifications.clientId, clientId), isNull(clientNotifications.readAt)));
  return r?.n ?? 0;
}

export async function clientClaims(clientId: string) {
  return db
    .select({ claim: claims, clientStatus: claimClientStatuses.label })
    .from(claims)
    .leftJoin(claimClientStatuses, eq(claimClientStatuses.id, claims.clientStatusId))
    .where(and(eq(claims.clientId, clientId), ne(claims.declarationState, 'abandoned')))
    .orderBy(desc(claims.lastActivityAt));
}

export async function openDocumentRequests(clientId: string) {
  return db
    .select({ request: claimDocumentRequests, reference: claims.reference, claimId: claims.id })
    .from(claimDocumentRequests)
    .innerJoin(claims, eq(claims.id, claimDocumentRequests.claimId))
    .where(and(eq(claims.clientId, clientId), eq(claimDocumentRequests.status, 'open')))
    .orderBy(desc(claimDocumentRequests.createdAt));
}

type Kind = 'contract_document' | 'attestation' | 'other' | 'claim_document' | 'claim_photo' | 'message_attachment';

/** Documents visibles par le client (les siens et ceux de ses entreprises). */
export async function clientDocuments(clientId: string, kinds?: Kind[]) {
  const companies = await clientCompanyIds(clientId);
  const owner = companies.length ? or(eq(clientFiles.clientId, clientId), inArray(clientFiles.companyId, companies)) : eq(clientFiles.clientId, clientId);
  return db
    .select()
    .from(clientFiles)
    .where(and(owner, eq(clientFiles.visibleToClient, true), isNull(clientFiles.deletedAt), kinds?.length ? inArray(clientFiles.kind, kinds) : undefined))
    .orderBy(desc(clientFiles.createdAt));
}

/** Fils de discussion : déclarations validées, dernier message visible et nombre de non-lus. */
export async function clientThreads(clientId: string) {
  return db
    .select({
      id: claims.id,
      reference: claims.reference,
      lastActivityAt: claims.lastActivityAt,
      unread: sql<number>`(select count(*)::int from claim_messages m where m.claim_id = ${claims.id} and m.visibility = 'client' and m.read_by_client_at is null and m.author <> 'client')`,
      last: sql<string | null>`(select m.body from claim_messages m where m.claim_id = ${claims.id} and m.visibility = 'client' order by m.created_at desc limit 1)`,
    })
    .from(claims)
    .where(and(eq(claims.clientId, clientId), eq(claims.declarationState, 'validated')))
    .orderBy(desc(claims.lastActivityAt));
}

export async function clientNotificationsList(clientId: string, limit = 100) {
  return db.select().from(clientNotifications).where(eq(clientNotifications.clientId, clientId)).orderBy(desc(clientNotifications.createdAt)).limit(limit);
}

export async function clientDashboard(clientId: string) {
  const [contractsList, claimsList, requests, notifications, unread, unreadMessages] = await Promise.all([
    clientContracts(clientId),
    clientClaims(clientId),
    openDocumentRequests(clientId),
    clientNotificationsList(clientId, 5),
    unreadNotifications(clientId),
    db
      .select({ n: count() })
      .from(claimMessages)
      .innerJoin(claims, eq(claims.id, claimMessages.claimId))
      .where(and(eq(claims.clientId, clientId), eq(claimMessages.visibility, 'client'), isNull(claimMessages.readByClientAt), ne(claimMessages.author, 'client'))),
  ]);
  return { contracts: contractsList, claims: claimsList, requests, notifications, unread, unreadMessages: unreadMessages[0]?.n ?? 0 };
}
