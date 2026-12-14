/**
 * Évaluation des conditions (critères commerciaux des campagnes et critères de scoring).
 * Pur et déterministe : sans critère configuré, aucun score n'est calculé.
 */
import type { CompanyFacts, RuleCondition } from './types';

const list = (v?: string) => (v ?? '').split(/[,;\n]+/).map((s) => s.trim().toUpperCase()).filter(Boolean);

export function evaluateCondition(c: RuleCondition, facts: CompanyFacts): boolean {
  const raw = (facts as Record<string, unknown>)[c.field];
  const values = Array.isArray(raw) ? raw.map((x) => String(x).toUpperCase()) : raw === null || raw === undefined ? [] : [String(raw).toUpperCase()];
  const target = (c.value ?? '').trim().toUpperCase();
  switch (c.operator) {
    case 'is_true':
      return typeof raw === 'boolean' ? raw : values.length > 0;
    case 'is_false':
      return typeof raw === 'boolean' ? !raw : values.length === 0;
    case 'equals':
      return values.includes(target);
    case 'not_equals':
      return !values.includes(target);
    case 'in':
      return values.some((v) => list(c.value).includes(v));
    case 'not_in':
      return !values.some((v) => list(c.value).includes(v));
    case 'starts_with':
      return list(c.value).some((p) => values.some((v) => v.startsWith(p)));
    case 'gte':
    case 'lte': {
      if (raw === null || raw === undefined || raw === '') return false;
      const n = Number(raw);
      const t = Number(c.value);
      if (Number.isNaN(n) || Number.isNaN(t) || (c.value ?? '').trim() === '') return false;
      return c.operator === 'gte' ? n >= t : n <= t;
    }
    default:
      return false;
  }
}

/** Critères commerciaux d'une campagne : tous les critères d'inclusion, aucun critère d'exclusion. */
export function matchesCommercialCriteria(facts: CompanyFacts, include: RuleCondition[] = [], exclude: RuleCondition[] = []) {
  return include.every((c) => evaluateCondition(c, facts)) && !exclude.some((c) => evaluateCondition(c, facts));
}

export interface ScoringCriterion {
  id: string;
  name: string;
  enabled: boolean;
  condition: RuleCondition;
  weight: number;
}
export interface ScoringThreshold {
  minScore: number;
  priorityId: string;
  qualifies: boolean;
}

export interface ScoreResult {
  /** null si aucun critère actif n'est configuré : rien n'est inventé. */
  score: number | null;
  matched: string[];
  priorityId: string | null;
  /** null si aucun seuil n'est configuré. */
  qualified: boolean | null;
}

export function computeScore(facts: CompanyFacts, criteria: ScoringCriterion[], thresholds: ScoringThreshold[]): ScoreResult {
  const active = criteria.filter((c) => c.enabled);
  if (!active.length) return { score: null, matched: [], priorityId: null, qualified: null };
  const matched = active.filter((c) => evaluateCondition(c.condition, facts));
  const score = matched.reduce((s, c) => s + c.weight, 0);
  const reached = [...thresholds].sort((a, b) => b.minScore - a.minScore).find((t) => score >= t.minScore);
  return {
    score,
    matched: matched.map((c) => c.name),
    priorityId: reached?.priorityId ?? null,
    qualified: thresholds.length ? Boolean(reached?.qualifies) : null,
  };
}
