import Link from 'next/link';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatEmails, chatEmailTemplates } from '@/lib/db/schema';
import type { SessionUser } from '@/lib/auth/session';
import { conversationDetail, inbox, inboxCounts, INBOX_TABS, markReadByStaff, type InboxTab } from '@/lib/assistance/admin-queries';
import { HUMAN_STATES, PRIORITIES, eventLabel, handoffLabel, priorityInfo, stateInfo, type ConversationState } from '@/lib/assistance/config';
import { getChatSettings, hasChat } from '@/lib/assistance/server';
import { agentName, loadCandidates } from '@/lib/assistance/handoff';
import { conversationCommand, emailClientAction, noteAction, proposeKnowledgeAction, reassignAction, replyAction, takeOverAction } from '@/lib/assistance/actions';
import { Badge, Empty } from '@/components/admin/ui';
import { ActionForm } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { AutoRefresh, EmailComposer, ReplyComposer } from './parts';

const dt = (d: Date | null | undefined) => (d ? d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const EMAIL_STATUS: Record<string, { label: string; tone: string }> = {
  sending: { label: 'Envoi en cours', tone: 'bg-slate-100 text-slate-700' },
  sent: { label: 'Accepté par le service d’envoi', tone: 'bg-emerald-100 text-emerald-800' },
  failed: { label: 'Échec de l’envoi', tone: 'bg-red-100 text-red-800' },
  not_configured: { label: 'Non envoyé (service non configuré)', tone: 'bg-amber-100 text-amber-800' },
};

export async function Inbox({ user, tab, q, selectedId }: { user: SessionUser; tab: InboxTab; q: string; selectedId: string | null }) {
  const [rows, counts] = await Promise.all([inbox(tab, user.id, q), inboxCounts(user.id)]);
  const qs = (t: string) => `?vue=${t}${q ? `&q=${encodeURIComponent(q)}` : ''}`;
  return (
    <div className="grid gap-4 xl:grid-cols-[180px_300px_1fr]">
      <AutoRefresh seconds={5} />
      <nav aria-label="Files de conversations" className="flex gap-1 overflow-x-auto xl:flex-col">
        {INBOX_TABS.map((t) => (
          <Link
            key={t.value}
            href={`/admin/assistance/conversations${qs(t.value)}`}
            aria-current={t.value === tab ? 'page' : undefined}
            className="flex items-center justify-between gap-2 rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold whitespace-nowrap text-navy hover:bg-mist aria-[current=page]:border-navy aria-[current=page]:bg-navy aria-[current=page]:text-white"
          >
            {t.label}
            <span className="text-xs opacity-80">{counts[t.value]}</span>
          </Link>
        ))}
      </nav>

      <section aria-label="Liste des conversations" className="min-w-0">
        <form className="mb-2 flex gap-2" method="get">
          <input type="hidden" name="vue" value={tab} />
          <input name="q" defaultValue={q} placeholder="Référence, nom, e-mail…" className="field-input min-h-0 py-1.5 text-sm" aria-label="Rechercher" />
        </form>
        {rows.length === 0 ? (
          <Empty>Aucune conversation.</Empty>
        ) : (
          <ul className="grid max-h-[75vh] gap-1.5 overflow-y-auto pr-1">
            {rows.map(({ c, clientName, clientEmail, agent, unread, last }) => (
              <li key={c.id}>
                <Link
                  href={`/admin/assistance/conversations/${c.id}${qs(tab)}`}
                  className={`block rounded-xl border bg-white p-3 text-sm hover:border-brand ${c.id === selectedId ? 'border-navy ring-1 ring-navy' : 'border-line'}`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-bold text-navy">{clientName || clientEmail || c.visitorName || 'Visiteur'}</span>
                    {unread > 0 && <span className="rounded-full bg-brand px-1.5 text-[11px] text-white">{unread}</span>}
                  </span>
                  <span className="block truncate text-xs text-muted">{last ?? c.subject ?? c.reference}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-1">
                    <Badge tone={stateInfo(c.state).tone}>{stateInfo(c.state).label}</Badge>
                    {c.priority !== 'normal' && <Badge tone={priorityInfo(c.priority).tone}>{priorityInfo(c.priority).label}</Badge>}
                    <span className="text-[11px] text-muted">
                      {c.channel === 'client' ? 'Espace client' : 'Site'} · {dt(c.lastMessageAt)}
                      {agent ? ` · ${agent}` : ''}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Conversation" className="min-w-0">{selectedId ? <ConversationPane user={user} id={selectedId} /> : <Empty>Sélectionnez une conversation.</Empty>}</section>
    </div>
  );
}

async function ConversationPane({ user, id }: { user: SessionUser; id: string }) {
  const d = await conversationDetail(id);
  if (!d) return <Empty>Conversation introuvable.</Empty>;
  const { c, client } = d;
  const [settings, canHandle, canSupervise, templates, emails, candidates] = await Promise.all([
    getChatSettings(),
    hasChat(user, 'chat:handle'),
    hasChat(user, 'chat:supervise'),
    db.select().from(chatEmailTemplates).where(eq(chatEmailTemplates.active, true)),
    db.select().from(chatEmails).where(eq(chatEmails.conversationId, id)).orderBy(desc(chatEmails.createdAt)),
    loadCandidates(),
  ]);
  const mine = c.assignedToId === user.id;
  const human = HUMAN_STATES.includes(c.state as ConversationState);
  const closed = c.state === 'closed' || c.state === 'archived';
  const assignedName = c.assignedToId ? await agentName(c.assignedToId) : null;
  if (mine || !c.assignedToId) await markReadByStaff(id);
  const ctx = (c.context ?? {}) as { scenario?: { title?: string; display?: Record<string, string>; status?: string } | null };
  const contactName = client ? [client.firstName, client.lastName].filter(Boolean).join(' ') || client.email : c.visitorName || 'Visiteur non identifié';
  const contactEmail = client?.email ?? c.visitorEmail;
  const eligible = candidates.filter((x) => x.eligible);
  const cmd = (command: Parameters<typeof conversationCommand>[1]) => conversationCommand.bind(null, id, command);

  return (
    <div className="grid gap-4 2xl:grid-cols-[1fr_280px]">
      <div className="min-w-0 rounded-2xl border border-line bg-white">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line p-4">
          <div>
            <p className="font-display text-lg font-extrabold text-navy">{contactName}</p>
            <p className="text-xs text-muted">
              {c.reference} · {c.channel === 'client' ? 'Espace client (authentifié)' : 'Site public (non authentifié)'} · ouverte le {dt(c.createdAt)}
            </p>
            <div className="mt-1 flex flex-wrap gap-1">
              <Badge tone={stateInfo(c.state).tone}>{stateInfo(c.state).label}</Badge>
              <Badge tone={priorityInfo(c.priority).tone}>Priorité {priorityInfo(c.priority).label.toLowerCase()}</Badge>
              {assignedName && <Badge>Affectée à {assignedName}</Badge>}
            </div>
          </div>
          {canHandle && c.state !== 'archived' && (
            <div className="flex flex-wrap gap-2">
              {(c.state === 'resolved' || c.state === 'closed') && (
                <RunButton action={cmd('reopen')} className="btn btn-sm">
                  Rouvrir et prendre en charge
                </RunButton>
              )}
              {!closed && c.state !== 'resolved' && !mine && (!c.assignedToId || !human) && (
                <RunButton action={takeOverAction.bind(null, id)} className="btn btn-sm">
                  Prendre en charge
                </RunButton>
              )}
              {!closed && c.state !== 'resolved' && mine && c.state !== 'human_active' && (
                <RunButton action={takeOverAction.bind(null, id)} className="btn btn-sm">
                  Reprendre la main
                </RunButton>
              )}
              {(mine || canSupervise) && human && <RunButton action={cmd('resolve')}>Marquer résolue</RunButton>}
              {(mine || canSupervise) && human && <RunButton action={cmd('bot')}>Rendre la main à l’assistant</RunButton>}
              {!human && !closed && c.state !== 'resolved' && <RunButton action={cmd('resolve')}>Marquer résolue</RunButton>}
              {!closed && (mine || canSupervise || !c.assignedToId) && <RunButton action={cmd('close')}>Clôturer</RunButton>}
            </div>
          )}
        </header>

        {c.handoffReason && human && (
          <p className="border-b border-line bg-amber-50 px-4 py-2 text-sm text-amber-900">
            Transfert : {handoffLabel(c.handoffReason)}
            {c.handoffNote ? ` — ${c.handoffNote}` : ''} ({dt(c.handoffAt)})
          </p>
        )}
        {human && c.assignedToId && !mine && <p className="border-b border-line bg-sky px-4 py-2 text-sm text-navy">Conversation prise en charge par {assignedName} : vous ne pouvez pas y répondre sans réaffectation.</p>}

        <ol className="grid max-h-[60vh] gap-2 overflow-y-auto bg-mist p-4" aria-label="Messages">
          {d.messages.map(({ m, file }) => {
            const internal = m.visibility === 'internal';
            const fromUser = m.author === 'client' || m.author === 'visitor';
            const p = m.payload as { intentKey?: string; score?: number; scores?: number[]; knowledgeId?: string; trace?: { ip?: string; ua?: string; browser?: string; tab?: string | null; automation?: boolean; via?: string } };
            return (
              <li key={m.id} className={`max-w-[90%] rounded-xl border px-3 py-2 text-sm ${internal ? 'justify-self-center border-amber-200 bg-amber-50' : fromUser ? 'justify-self-start border-line bg-white' : m.author === 'system' ? 'justify-self-center border-line bg-white text-xs text-muted' : 'justify-self-end border-sky-strong bg-sky'}`}>
                <p className="mb-0.5 text-[11px] font-semibold text-muted">
                  {internal ? `Note interne · ${m.authorName ?? ''}` : m.author === 'bot' ? 'Assistant' : m.author === 'staff' ? (m.authorName ?? 'Conseiller') : m.author === 'system' ? 'Système' : contactName} · {dt(m.createdAt)}
                  {m.feedback === 1 ? ' · jugée utile' : m.feedback === -1 ? ' · jugée inutile' : ''}
                </p>
                <p className="whitespace-pre-line">{m.body}</p>
                {file && (
                  <a href={`/admin/assistance/fichiers/${file.id}`} className="link text-xs" target="_blank" rel="noopener noreferrer">
                    📎 {file.filename}
                  </a>
                )}
                {fromUser && p.trace && (
                  <p className="mt-1 text-[11px] text-muted" title="Empreintes non réversibles : elles permettent de reconnaître un même appareil sans conserver l’adresse IP">
                    Trace : {p.trace.via === 'widget' ? `onglet ${p.trace.tab}` : 'hors widget (appel direct)'} · {p.trace.browser} #{p.trace.ua} · adresse #{p.trace.ip}
                    {p.trace.automation ? ' · navigateur automatisé' : ''}
                  </p>
                )}
                {m.author === 'bot' && (p.intentKey || p.score !== undefined || p.scores) && (
                  <p className="mt-1 text-[11px] text-muted">
                    Interne : {p.intentKey ?? 'sans intention'}
                    {p.score !== undefined ? ` · confiance ${p.score}` : ''}
                    {p.scores ? ` · scores ${p.scores.join(' / ')}` : ''}
                  </p>
                )}
                {m.author === 'staff' && !internal && canHandle && (
                  <div className="mt-1">
                    <RunButton action={proposeKnowledgeAction.bind(null, id, m.id)} className="text-[11px] font-semibold text-brand-dark underline">
                      Ajouter à la base de connaissances
                    </RunButton>
                  </div>
                )}
              </li>
            );
          })}
        </ol>

        {canHandle && !closed && (
          <div className="grid gap-4 border-t border-line p-4">
            {mine && human ? (
              <ReplyComposer action={replyAction.bind(null, id)} canned={settings.cannedReplies} />
            ) : (
              <p className="text-sm text-muted">{human && c.assignedToId && !mine ? 'Réponse réservée au collaborateur affecté.' : 'Prenez la conversation en charge pour répondre : l’assistant automatique sera suspendu.'}</p>
            )}
            <details>
              <summary className="cursor-pointer text-sm font-semibold text-navy">Note interne (jamais visible par le client)</summary>
              <ActionForm action={noteAction.bind(null, id)} submitLabel="Ajouter la note" inlineSubmit resetOnSuccess className="mt-2 grid gap-2">
                <textarea name="body" rows={2} required maxLength={4000} className="field-input text-sm" />
              </ActionForm>
            </details>
            {contactEmail && (
              <details>
                <summary className="cursor-pointer text-sm font-semibold text-navy">Répondre par e-mail ({contactEmail})</summary>
                <div className="mt-2">
                  <EmailComposer action={emailClientAction.bind(null, id)} templates={templates} vars={{ 'client.prenom': client?.firstName ?? c.visitorName ?? '', 'conversation.reference': c.reference, 'conseiller.nom': await agentName(user.id), 'cabinet.nom': '' }} />
                </div>
              </details>
            )}
          </div>
        )}
      </div>

      <aside className="grid content-start gap-4 text-sm">
        <div className="rounded-2xl border border-line bg-white p-4">
          <h3 className="mb-2 font-extrabold">Contact</h3>
          <p>{contactName}</p>
          {contactEmail && <p className="text-muted">{contactEmail}</p>}
          {c.visitorPhone && <p className="text-muted">{c.visitorPhone}</p>}
          {client && (
            <Link href={`/admin/espace-client/clients/${client.id}`} className="link text-xs">
              Fiche client
            </Link>
          )}
          {!client && !c.contactConsentAt && <p className="mt-1 text-xs text-muted">Visiteur sans coordonnées : la réponse n’est visible que dans la fenêtre de discussion de son navigateur.</p>}
        </div>
        {canHandle && !closed && (
          <div className="rounded-2xl border border-line bg-white p-4">
            <h3 className="mb-2 font-extrabold">Gestion</h3>
            <div className="grid gap-2">
              <div className="flex flex-wrap gap-1">
                {PRIORITIES.map((p) => (
                  <RunButton key={p.value} action={cmd(`priority:${p.value}`)} className={`rounded-full border px-2 py-0.5 text-xs ${c.priority === p.value ? 'border-navy font-bold' : 'border-line'}`}>
                    {p.label}
                  </RunButton>
                ))}
              </div>
              {mine && human && (
                <div className="flex flex-wrap gap-1">
                  <RunButton action={cmd('waiting_customer')} className="rounded-full border border-line px-2 py-0.5 text-xs">
                    En attente du client
                  </RunButton>
                  <RunButton action={cmd('waiting_provider')} className="rounded-full border border-line px-2 py-0.5 text-xs">
                    En attente du fournisseur
                  </RunButton>
                  <RunButton action={cmd('release')} className="rounded-full border border-line px-2 py-0.5 text-xs">
                    Remettre en file
                  </RunButton>
                </div>
              )}
              {(mine || canSupervise || !c.assignedToId) && (
                <ActionForm action={reassignAction.bind(null, id)} submitLabel="Réaffecter" inlineSubmit submitClassName="btn-secondary btn-sm" className="grid gap-1.5">
                  <select name="userId" className="field-input min-h-0 py-1.5 text-sm" required defaultValue="" aria-label="Collaborateur">
                    <option value="" disabled>
                      Collaborateur…
                    </option>
                    {eligible.map((x) => (
                      <option key={x.userId} value={x.userId}>
                        {x.name}
                        {x.available ? '' : ' (indisponible)'} · {x.load} en cours
                      </option>
                    ))}
                  </select>
                  <input name="reason" maxLength={300} placeholder="Motif (facultatif)" className="field-input min-h-0 py-1.5 text-sm" />
                </ActionForm>
              )}
            </div>
          </div>
        )}
        {ctx.scenario?.display && Object.keys(ctx.scenario.display).length > 0 && (
          <div className="rounded-2xl border border-line bg-white p-4">
            <h3 className="mb-2 font-extrabold">Réponses du scénario « {ctx.scenario.title} »</h3>
            <dl className="grid gap-1">
              {Object.entries(ctx.scenario.display).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {emails.length > 0 && (
          <div className="rounded-2xl border border-line bg-white p-4">
            <h3 className="mb-2 font-extrabold">E-mails envoyés</h3>
            <ul className="grid gap-2">
              {emails.map((e) => (
                <li key={e.id}>
                  <p className="font-semibold">{e.subject}</p>
                  <p className="text-xs text-muted">{dt(e.createdAt)}</p>
                  <Badge tone={EMAIL_STATUS[e.status]?.tone}>{EMAIL_STATUS[e.status]?.label ?? e.status}</Badge>
                </li>
              ))}
            </ul>
          </div>
        )}
        {d.history.length > 0 && (
          <div className="rounded-2xl border border-line bg-white p-4">
            <h3 className="mb-2 font-extrabold">Conversations précédentes</h3>
            <ul className="grid gap-1">
              {d.history.map((h) => (
                <li key={h.id}>
                  <Link href={`/admin/assistance/conversations/${h.id}?vue=toutes`} className="link text-xs">
                    {h.reference}
                  </Link>{' '}
                  <span className="text-xs text-muted">
                    {stateInfo(h.state).label} · {dt(h.lastMessageAt)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <details className="rounded-2xl border border-line bg-white p-4">
          <summary className="cursor-pointer font-extrabold">Historique des actions</summary>
          <ul className="mt-2 grid gap-1 text-xs">
            {d.events.map(({ e, user: u }) => (
              <li key={e.id}>
                {dt(e.createdAt)} · {eventLabel(e.type)}
                {e.toState ? ` → ${stateInfo(e.toState).label}` : ''}
                {u ? ` · ${u}` : ''}
              </li>
            ))}
          </ul>
        </details>
      </aside>
    </div>
  );
}
