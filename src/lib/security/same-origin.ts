import 'server-only';

/** Refuse les requêtes provenant d'une autre origine (protection CSRF des API JSON publiques). */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function readJson(req: Request, maxBytes = 50_000): Promise<unknown> {
  if (!req.headers.get('content-type')?.includes('application/json')) throw new Error('content-type');
  const text = await req.text();
  if (text.length > maxBytes) throw new Error('too-large');
  return JSON.parse(text);
}
