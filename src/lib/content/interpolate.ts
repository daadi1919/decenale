/**
 * Remplace les variables {{groupe.cle}} par les paramètres administrables.
 * Une valeur manquante est rendue « [à compléter] » pour rester visible et vérifiable.
 */
export function interpolate(text: string, values: Record<string, Record<string, unknown>>, missing = '[à compléter]'): string {
  return text.replace(/\{\{\s*([a-z]+)\.([a-zA-Z0-9]+)\s*\}\}/g, (_, group: string, key: string) => {
    const v = values[group]?.[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number') return String(v);
    return missing;
  });
}
