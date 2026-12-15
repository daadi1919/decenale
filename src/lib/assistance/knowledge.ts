import 'server-only';
/**
 * Base de connaissances côté serveur : index de recherche (uniquement les connaissances
 * publiées et valides à la date du jour, filtrées par canal), historique des versions.
 * L'index est gardé en mémoire 60 secondes par instance et invalidé à chaque modification.
 */
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatIntents, chatKnowledge, chatKnowledgeRevisions, chatSynonyms, type ChatKnowledge } from '@/lib/db/schema';
import { audienceAllows, knowledgeUsable, type Channel } from './config';
import { buildIndex, buildSynonyms, type MatchIndex } from './nlu';
import { todayIso } from './server';

export interface KnowledgeMeta {
  id: string;
  title: string;
  answer: string;
  altAnswers: string[];
  kind: string;
  partnerId: string | null;
  contractType: string;
  links: { label: string; url: string }[];
  documents: { label: string; url: string }[];
  intentId: string | null;
  intentKey: string | null;
  intentLabel: string | null;
  category: string;
  alwaysHuman: boolean;
  scenarioId: string | null;
}

interface CachedIndex {
  at: number;
  index: MatchIndex;
  meta: Map<string, KnowledgeMeta>;
}
const cacheByChannel = new Map<string, CachedIndex>();
const TTL_MS = 60_000;

export function invalidateKnowledgeIndex() {
  cacheByChannel.clear();
}

export async function loadSynonymEntries() {
  const rows = await db.select().from(chatSynonyms).where(eq(chatSynonyms.active, true));
  return rows.map((r) => ({ term: r.term, equivalents: r.equivalents }));
}

export async function getKnowledgeIndex(channel: Channel, opts: { boost: boolean; maxBoost: number }): Promise<CachedIndex> {
  const key = `${channel}:${opts.boost ? opts.maxBoost : 0}`;
  const hit = cacheByChannel.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit;

  const today = todayIso();
  const rows = await db
    .select({ k: chatKnowledge, intent: chatIntents })
    .from(chatKnowledge)
    .leftJoin(chatIntents, eq(chatIntents.id, chatKnowledge.intentId))
    .where(eq(chatKnowledge.status, 'published'));
  const usable = rows.filter(({ k, intent }) => knowledgeUsable(k, today) && audienceAllows(k.audience, channel) && (!intent || intent.active));
  const syn = buildSynonyms(await loadSynonymEntries());
  const clamp = (b: number) => (opts.boost ? Math.max(-opts.maxBoost, Math.min(opts.maxBoost, b)) : 0);
  const index = buildIndex(
    usable.map(({ k, intent }) => ({
      id: k.id,
      intentKey: intent?.key ?? null,
      category: intent?.category || k.category,
      label: intent?.label || k.title,
      phrases: [...k.questions, ...k.variants, k.title],
      keywords: [...k.keywords, ...k.synonyms],
      boost: clamp(k.boost),
    })),
    syn,
  );
  const meta = new Map<string, KnowledgeMeta>();
  for (const { k, intent } of usable)
    meta.set(k.id, {
      id: k.id,
      title: k.title,
      answer: k.answer,
      altAnswers: k.altAnswers,
      kind: k.kind,
      partnerId: k.partnerId,
      contractType: k.contractType,
      links: k.links,
      documents: k.documents,
      intentId: intent?.id ?? null,
      intentKey: intent?.key ?? null,
      intentLabel: intent?.label ?? null,
      category: intent?.category || k.category,
      alwaysHuman: intent?.alwaysHuman ?? false,
      scenarioId: intent?.scenarioId ?? null,
    });
  const entry = { at: Date.now(), index, meta };
  cacheByChannel.set(key, entry);
  return entry;
}

/** Enregistre l'état d'une connaissance dans son historique (avant / après modification). */
export async function recordRevision(k: ChatKnowledge, action: string, userId: string | null, note?: string | null) {
  const { createdAt: _c, updatedAt: _u, usageCount: _a, helpfulCount: _b, unhelpfulCount: _d, boost: _e, lastUsedAt: _f, ...snapshot } = k;
  await db.insert(chatKnowledgeRevisions).values({ knowledgeId: k.id, version: k.version, action, snapshot: snapshot as unknown as Record<string, unknown>, userId, note: note ?? null });
}

export async function getKnowledge(id: string) {
  const [k] = await db.select().from(chatKnowledge).where(and(eq(chatKnowledge.id, id)));
  return k ?? null;
}
