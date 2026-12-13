import 'server-only';
import { db } from '@/lib/db';
import { leadEvents } from '@/lib/db/schema';
import { getSettings } from '@/lib/content/queries';
import { parseEmailList, sendEmail } from '@/lib/notifications';
import { LEAD_TYPE_LABELS } from './status';

export async function notifyNewLead(lead: {
  id: string;
  reference: string;
  type: keyof typeof LEAD_TYPE_LABELS;
  companyName: string | null;
  primaryTrade: string | null;
}) {
  try {
    const { quote, site } = await getSettings();
    const to = parseEmailList(quote.notifyEmails);
    if (!to.length) return;
    const base = process.env.NEXT_PUBLIC_SITE_URL ?? '';
    const sent = await sendEmail(
      to,
      `[${site.name || 'Site'}] Nouvelle demande ${LEAD_TYPE_LABELS[lead.type].toLowerCase()} ${lead.reference}`,
      [
        `Référence : ${lead.reference}`,
        `Type : ${LEAD_TYPE_LABELS[lead.type]}`,
        lead.companyName ? `Entreprise : ${lead.companyName}` : null,
        lead.primaryTrade ? `Métier : ${lead.primaryTrade}` : null,
        '',
        `Consulter : ${base}/admin/demandes/${lead.id}`,
      ]
        .filter((l) => l !== null)
        .join('\n'),
    );
    if (sent) await db.insert(leadEvents).values({ leadId: lead.id, type: 'notification', note: `E-mail envoyé à ${to.length} destinataire(s)` });
  } catch (err) {
    console.error('[notify] échec', err);
  }
}
