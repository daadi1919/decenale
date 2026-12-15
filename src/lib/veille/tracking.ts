import 'server-only';
/**
 * Suivi technique d'une campagne : dernière tâche de collecte (active de préférence) et totaux
 * mesurés en base. Données sérialisables, partagées par la page et par la route d'actualisation.
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { veilleJobs } from '@/lib/db/schema';

export interface TrackingTotals {
  companies: number;
  people: number;
  phones: number;
  emails: number;
}

export interface TrackingJob {
  id: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  heartbeatAt: string | null;
  lockedUntil: string | null;
  error: string | null;
  progress: Record<string, unknown>;
}

export interface CampaignTracking {
  job: TrackingJob | null;
  totals: TrackingTotals;
  /** Instant du calcul côté serveur (ISO, UTC). */
  at: string;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const COLLECT_TYPES: ('collect' | 'sync')[] = ['collect', 'sync'];

export async function getCampaignTracking(campaignId: string): Promise<CampaignTracking> {
  const [active] = await db
    .select()
    .from(veilleJobs)
    .where(and(eq(veilleJobs.campaignId, campaignId), inArray(veilleJobs.type, COLLECT_TYPES), inArray(veilleJobs.status, ['running', 'queued', 'paused'])))
    .orderBy(desc(veilleJobs.createdAt))
    .limit(1);
  const [job] = active
    ? [active]
    : await db
        .select()
        .from(veilleJobs)
        .where(and(eq(veilleJobs.campaignId, campaignId), inArray(veilleJobs.type, COLLECT_TYPES)))
        .orderBy(desc(veilleJobs.createdAt))
        .limit(1);
  // Totaux mesurés en base pour les entreprises rattachées à la campagne (collecte et enrichissement confondus).
  const [totals] = await db.execute<{ companies: number; people: number; phones: number; emails: number }>(sql`
    select
      (select count(*)::int from veille_company_campaigns cc where cc.campaign_id = ${campaignId}) as companies,
      (select count(distinct m.person_id)::int from veille_mandates m join veille_company_campaigns cc on cc.company_id = m.company_id where cc.campaign_id = ${campaignId}) as people,
      (select count(*)::int from veille_contacts k join veille_company_campaigns cc on cc.company_id = k.company_id where cc.campaign_id = ${campaignId} and k.kind = 'phone') as phones,
      (select count(*)::int from veille_contacts k join veille_company_campaigns cc on cc.company_id = k.company_id where cc.campaign_id = ${campaignId} and k.kind = 'email') as emails`);
  return {
    job: job
      ? {
          id: job.id,
          status: job.status,
          attempts: job.attempts,
          maxAttempts: job.maxAttempts,
          createdAt: job.createdAt.toISOString(),
          startedAt: iso(job.startedAt),
          finishedAt: iso(job.finishedAt),
          heartbeatAt: iso(job.heartbeatAt),
          lockedUntil: iso(job.lockedUntil),
          error: job.error,
          progress: job.progress,
        }
      : null,
    totals: totals ?? { companies: 0, people: 0, phones: 0, emails: 0 },
    at: new Date().toISOString(),
  };
}
