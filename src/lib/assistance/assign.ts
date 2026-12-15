/**
 * Choix du collaborateur à qui confier une conversation (fichier pur). Ordre appliqué :
 * collaborateurs habilités et disponibles, sous leur charge maximale ; conseiller référent du
 * client s'il en fait partie ; règles d'affectation de la catégorie ; spécialité déclarée ;
 * puis charge la plus faible et affectation la plus ancienne. Aucun candidat : file d'attente.
 */
export interface AgentCandidate {
  userId: string;
  name: string;
  /** Habilité à prendre en charge (droit « chat:handle ») et compte actif. */
  eligible: boolean;
  available: boolean;
  /** Conversations en cours (affectées, en ligne, en attente du client ou du fournisseur). */
  load: number;
  /** 0 = sans limite. */
  maxActive: number;
  specialties: string[];
  lastAssignedAt: number | null;
}

export interface AssignInput {
  category: string | null;
  referentId: string | null;
  preferReferent: boolean;
  rules: { category: string; userIds: string[] }[];
}

export function selectAssignee(candidates: AgentCandidate[], input: AssignInput): { userId: string; why: string } | null {
  const pool = candidates.filter((c) => c.eligible && c.available && (c.maxActive === 0 || c.load < c.maxActive));
  if (!pool.length) return null;
  const best = (list: AgentCandidate[]) => [...list].sort((a, b) => a.load - b.load || (a.lastAssignedAt ?? 0) - (b.lastAssignedAt ?? 0) || a.name.localeCompare(b.name))[0]!;

  if (input.preferReferent && input.referentId) {
    const ref = pool.find((c) => c.userId === input.referentId);
    if (ref) return { userId: ref.userId, why: 'Conseiller référent du client' };
  }
  const cat = (input.category ?? '').trim().toLowerCase();
  if (cat) {
    const rule = input.rules.find((r) => r.category.trim().toLowerCase() === cat);
    const ruled = rule ? pool.filter((c) => rule.userIds.includes(c.userId)) : [];
    if (ruled.length) return { userId: best(ruled).userId, why: `Règle d’affectation « ${rule!.category} »` };
    const specialists = pool.filter((c) => c.specialties.some((s) => s.trim().toLowerCase() === cat));
    if (specialists.length) return { userId: best(specialists).userId, why: `Spécialité « ${input.category} »` };
  }
  return { userId: best(pool).userId, why: 'Charge de travail la plus faible' };
}
