import Link from 'next/link';
import { getCurrentUser } from '@/lib/auth/session';
import { hasMail } from '@/lib/emailing/server';
import { communicationsFor } from '@/lib/emailing/queries';
import { Card } from '@/components/admin/ui';
import { fmtDate, MessageStatus } from './ui';

/**
 * Historique des e-mails de prospection d'une fiche existante (veille ou demande).
 * Lecture seule ; invisible sans le droit « Emailing — lecture » ou sans contact rattaché.
 */
export async function MailHistoryCard(link: { veilleCompanyId?: string; leadId?: string }) {
  const user = await getCurrentUser();
  if (!user || !(await hasMail(user, 'mail:read'))) return null;
  const { contacts, messages } = await communicationsFor(link);
  if (!contacts.length) return null;
  return (
    <Card title="E-mails de prospection">
      {messages.length === 0 ? (
        <p className="text-sm text-muted">Aucun e-mail envoyé ({contacts.length} contact(s) rattaché(s)).</p>
      ) : (
        <ul className="grid gap-2 text-sm">
          {messages.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted">{fmtDate(m.sentAt ?? m.createdAt)}</span>
              <span>{m.campaign ?? (m.kind === 'test' ? 'Test' : '—')}</span>
              <MessageStatus status={m.status} />
              <span className="text-xs text-muted">{m.toEmail}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs">
        {contacts.map((c) => (
          <Link key={c.id} className="link mr-3" href={`/admin/emailing/contacts/${c.id}`}>Fiche contact {c.email ?? ''}</Link>
        ))}
      </p>
    </Card>
  );
}
