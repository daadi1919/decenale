/**
 * Référentiel géographique officiel (API Découpage administratif, geo.api.gouv.fr) :
 * départements d'une région, sans liste codée en dur. Résultats mis en cache en mémoire.
 */
import { sourceJson } from '../engine/http';
import type { Ctx } from '../engine/context';

const cache = new Map<string, string[]>();

export async function departmentsOfRegions(ctx: Ctx, regions: string[]): Promise<string[]> {
  const out = new Set<string>();
  for (const r of regions) {
    const code = r.trim();
    if (!/^\d{2,3}$/.test(code)) continue;
    let list = cache.get(code);
    if (!list) {
      const { data } = await sourceJson<{ code: string }[]>(ctx, 'geo-api', `https://geo.api.gouv.fr/regions/${code}/departements?fields=code`, {}, { okStatuses: [404] });
      list = (data ?? []).map((d) => d.code);
      cache.set(code, list);
    }
    list.forEach((d) => out.add(d));
  }
  return [...out];
}

export async function listRegions(ctx: Ctx): Promise<{ code: string; nom: string }[]> {
  const { data } = await sourceJson<{ code: string; nom: string }[]>(ctx, 'geo-api', 'https://geo.api.gouv.fr/regions?fields=code,nom', {});
  return data ?? [];
}
