import Link from 'next/link';
import { count, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatAgents, chatConversations, chatKnowledge, chatProposals, chatScenarios, chatUnresolved } from '@/lib/db/schema';
import { getChatSettings, hasChat, requireChat } from '@/lib/assistance/server';
import { QUEUE_STATES, isOpenAt } from '@/lib/assistance/config';
import { setMyAvailabilityAction } from '@/lib/assistance/actions';
import { Card, PageHeader } from '@/components/admin/ui';
import { RunButton } from '@/components/admin/veille/parts';

export const metadata = { title: 'Chatbot & Assistance' };

export default async function AssistanceOverview() {
  const user = await requireChat('chat:read');
  const settings = await getChatSettings();
  const [[queue], [mine], [botActive], [published], [pending], [proposals], [unresolved], [scenarios], [me]] = await Promise.all([
    db.select({ n: count() }).from(chatConversations).where(inArray(chatConversations.state, QUEUE_STATES)),
    db.select({ n: count() }).from(chatConversations).where(eq(chatConversations.assignedToId, user.id)),
    db.select({ n: count() }).from(chatConversations).where(inArray(chatConversations.state, ['bot_active', 'clarification_required'])),
    db.select({ n: count() }).from(chatKnowledge).where(eq(chatKnowledge.status, 'published')),
    db.select({ n: count() }).from(chatKnowledge).where(inArray(chatKnowledge.status, ['pending', 'to_review'])),
    db.select({ n: count() }).from(chatProposals).where(eq(chatProposals.status, 'pending')),
    db.select({ n: count() }).from(chatUnresolved).where(eq(chatUnresolved.status, 'open')),
    db.select({ n: count() }).from(chatScenarios),
    db.select({ available: chatAgents.available }).from(chatAgents).where(eq(chatAgents.userId, user.id)),
  ]);
  const canHandle = await hasChat(user, 'chat:handle');
  const available = me?.available ?? true;
  const emailReady = Boolean(process.env.RESEND_API_KEY && process.env.NOTIFY_FROM_EMAIL);
  const stats = [
    { label: 'En attente d’un conseiller', value: queue?.n ?? 0, href: '/admin/assistance/conversations?vue=file', alert: (queue?.n ?? 0) > 0 },
    { label: 'Mes conversations', value: mine?.n ?? 0, href: '/admin/assistance/conversations?vue=mes' },
    { label: 'Avec l’assistant', value: botActive?.n ?? 0, href: '/admin/assistance/conversations?vue=bot' },
    { label: 'Connaissances publiées', value: published?.n ?? 0, href: '/admin/assistance/connaissances?statut=published' },
    { label: 'Connaissances à valider', value: pending?.n ?? 0, href: '/admin/assistance/connaissances?statut=pending', alert: (pending?.n ?? 0) > 0 },
    { label: 'Propositions d’apprentissage', value: proposals?.n ?? 0, href: '/admin/assistance/apprentissage' },
    { label: 'Questions non résolues', value: unresolved?.n ?? 0, href: '/admin/assistance/apprentissage?vue=questions' },
    { label: 'Scénarios', value: scenarios?.n ?? 0, href: '/admin/assistance/scenarios' },
  ];
  const checklist = [
    { ok: (published?.n ?? 0) > 0, label: 'Au moins une connaissance publiée (sinon l’assistant transfère toutes les questions).', href: '/admin/assistance/connaissances' },
    { ok: settings.channels.public || settings.channels.client, label: 'Canal activé (site public et/ou espace client).', href: '/admin/assistance/parametres' },
    { ok: emailReady, label: 'Service d’envoi d’e-mails configuré (RESEND_API_KEY et NOTIFY_FROM_EMAIL) pour prévenir les collaborateurs.', href: null },
    { ok: Boolean(process.env.CRON_SECRET), label: 'Tâche planifiée sécurisée (CRON_SECRET) pour les escalades et clôtures automatiques.', href: null },
  ];
  return (
    <>
      <PageHeader
        title="Chatbot & Assistance"
        description="Assistant conversationnel sans intelligence artificielle générative : base de connaissances validée, règles, scénarios et transfert vers un conseiller dans la même conversation."
        actions={
          canHandle ? (
            <RunButton action={setMyAvailabilityAction.bind(null, !available)} className={available ? 'btn-secondary btn-sm' : 'btn btn-sm'}>
              {available ? 'Me rendre indisponible' : 'Me rendre disponible'}
            </RunButton>
          ) : undefined
        }
      />
      <p className="mb-4 text-sm text-muted">
        Vous êtes <strong>{canHandle ? (available ? 'disponible' : 'indisponible') : 'en consultation seule'}</strong>. Horaires d’ouverture : {isOpenAt(settings.hours, new Date()) ? 'service ouvert actuellement' : 'service fermé actuellement'}.
      </p>
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((s) => (
          <Link key={s.label} href={s.href} className={`rounded-2xl border bg-white p-4 hover:border-navy ${s.alert ? 'border-amber-300' : 'border-line'}`}>
            <p className="text-2xl font-black">{s.value}</p>
            <p className="text-sm text-muted">{s.label}</p>
          </Link>
        ))}
      </div>
      <Card title="Mise en service">
        <ul className="grid gap-2 text-sm">
          {checklist.map((c) => (
            <li key={c.label} className="flex items-start gap-2">
              <span aria-hidden="true" className={c.ok ? 'text-ok' : 'text-amber-600'}>
                {c.ok ? '✔' : '•'}
              </span>
              <span>
                <span className="sr-only">{c.ok ? 'Fait : ' : 'À faire : '}</span>
                {c.href && !c.ok ? (
                  <Link href={c.href} className="link">
                    {c.label}
                  </Link>
                ) : (
                  c.label
                )}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
