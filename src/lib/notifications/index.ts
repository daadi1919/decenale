import 'server-only';

/**
 * Notifications sortantes. Canal disponible : e-mail via l'API Resend (si configurée).
 * Les messages ne contiennent que le strict nécessaire ; le détail reste dans le back-office.
 */
export async function sendEmail(to: string[], subject: string, text: string, html?: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.NOTIFY_FROM_EMAIL;
  if (!key || !from || !to.length) return false;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(html ? { from, to, subject, text, html } : { from, to, subject, text }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) console.error('[notifications] Envoi e-mail refusé', res.status);
  return res.ok;
}

export function parseEmailList(value: string): string[] {
  return value
    .split(/[,;\s]+/)
    .map((v) => v.trim())
    .filter((v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v))
    .slice(0, 10);
}
