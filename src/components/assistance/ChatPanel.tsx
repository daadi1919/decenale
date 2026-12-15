'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Fenêtre de conversation (widget du site et page de l'espace client). Le même moteur répond
 * sur les deux canaux ; les nouveaux messages sont récupérés par interrogation périodique
 * (plus fréquente quand un conseiller est en ligne), uniquement quand la fenêtre est visible.
 */

type Phase = 'bot' | 'queue' | 'human' | 'resolved' | 'closed';
interface Msg {
  id: string;
  author: 'client' | 'visitor' | 'bot' | 'staff' | 'system';
  authorName: string | null;
  kind: string;
  body: string;
  at: string;
  fileId: string | null;
  choices?: { value: string; label: string }[];
  suggestions?: string[];
  links?: { label: string; url: string }[];
  input?: { type: string; placeholder?: string; multiple?: boolean };
  feedback?: number;
  actions?: string[];
  satisfaction?: boolean;
  contactPrompt?: string;
}
/**
 * Traçabilité (visible des seuls collaborateurs) : identifiant aléatoire propre à l'onglet et indicateur
 * de navigateur piloté par un automate (navigator.webdriver). Aucune donnée personnelle.
 */
function traceHeaders(): Record<string, string> {
  try {
    let tab = sessionStorage.getItem('md-chat-tab');
    if (!tab) {
      tab = Math.random().toString(36).slice(2, 10);
      sessionStorage.setItem('md-chat-tab', tab);
    }
    return { 'x-chat-tab': tab, 'x-chat-automation': navigator.webdriver ? '1' : '0' };
  } catch {
    return {};
  }
}

interface View {
  id: string;
  reference: string;
  phase: Phase;
  agent: string | null;
  botName: string;
  canUpload: boolean;
  satisfaction: number | null;
  hasContact: boolean;
  messages: Msg[];
}

const URL_RE = /(https?:\/\/[^\s)]+)/g;
function RichText({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} className="break-all font-semibold underline underline-offset-2" target={typeof window !== 'undefined' && p.startsWith(window.location.origin) ? undefined : '_blank'} rel="noopener noreferrer">
            {p.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

export function ChatPanel({ channel, accent = 'brand', initialId, onClose, className = '', title }: { channel: 'public' | 'client'; accent?: 'brand' | 'navy'; initialId?: string | null; onClose?: () => void; className?: string; title?: string }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const bg = accent === 'navy' ? 'bg-navy' : 'bg-brand';

  const merge = useCallback((next: View, replace = false) => {
    setView((prev) => {
      if (!prev || replace || prev.id !== next.id) return next;
      const known = new Set(prev.messages.map((m) => m.id));
      const added = next.messages.filter((m) => !known.has(m.id));
      // Les avis peuvent changer sur des messages déjà affichés : on garde la version serveur quand elle est fournie.
      return { ...next, messages: [...prev.messages, ...added] };
    });
  }, []);

  // Verrou : une seule création à la fois (double exécution des effets en développement, clics répétés).
  const starting = useRef(false);
  const start = useCallback(
    async (fresh = false) => {
      if (starting.current) return;
      starting.current = true;
      setError(null);
      try {
        const r = await fetch('/api/assistance', { method: 'POST', headers: { 'content-type': 'application/json', ...traceHeaders() }, body: JSON.stringify({ channel, conversationId: fresh ? undefined : (initialId ?? undefined), fresh }) });
        const j = await r.json();
        if (!j.ok) return setError(j.error ?? 'Assistance indisponible.');
        merge(j.conversation, true);
      } catch {
        setError('Connexion impossible. Vérifiez votre réseau.');
      } finally {
        starting.current = false;
      }
    },
    [channel, initialId, merge],
  );

  useEffect(() => {
    void start();
  }, [start]);

  // Interrogation périodique.
  const lastAt = view?.messages.at(-1)?.at ?? null;
  const phase = view?.phase;
  useEffect(() => {
    if (!view?.id) return;
    const delay = phase === 'human' || phase === 'queue' ? 3000 : 8000;
    const t = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const r = await fetch(`/api/assistance/${view.id}?channel=${channel}${lastAt ? `&after=${encodeURIComponent(lastAt)}` : ''}`, { cache: 'no-store' });
        const j = await r.json();
        if (j.ok) merge(j.conversation);
      } catch {
        /* nouvel essai au prochain intervalle */
      }
    }, delay);
    return () => clearInterval(t);
  }, [view?.id, phase, lastAt, channel, merge]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' });
  }, [view?.messages.length]);

  async function post(payload: Record<string, unknown>) {
    if (!view || busy) return false;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/assistance/${view.id}`, { method: 'POST', headers: { 'content-type': 'application/json', ...traceHeaders() }, body: JSON.stringify({ channel, ...payload }) });
      const j = await r.json();
      if (!j.ok) {
        setError(j.error ?? 'Envoi impossible.');
        return false;
      }
      merge(j.conversation);
      return true;
    } catch {
      setError('Envoi impossible. Vérifiez votre réseau.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function send(value?: string) {
    const body = (value ?? text).trim();
    if (!body) return;
    if (await post({ type: 'message', text: body })) {
      if (value === undefined) setText('');
      inputRef.current?.focus();
    }
  }
  const act = (action: Record<string, unknown>) => post({ type: 'action', action });

  async function upload(file: File) {
    if (!view) return;
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.set('file', file);
    try {
      const r = await fetch(`/api/assistance/${view.id}/fichiers`, { method: 'POST', headers: traceHeaders(), body: fd });
      const j = await r.json();
      if (!j.ok) setError(j.error ?? 'Envoi impossible.');
      else merge(j.conversation);
    } catch {
      setError('Envoi impossible.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  const msgs = view?.messages ?? [];
  const last = msgs.at(-1);
  const lastBot = [...msgs].reverse().find((m) => m.author !== 'client' && m.author !== 'visitor');
  const pendingInput = last && last.author === 'bot' ? last.input : undefined;
  const showContact = channel === 'public' && view && !view.hasContact && msgs.some((m) => m.contactPrompt);
  const ended = view?.phase === 'closed';

  return (
    <section className={`flex min-h-0 flex-col overflow-hidden bg-white ${className}`} aria-label={title ?? 'Assistance'}>
      <header className={`${bg} flex items-center gap-3 px-4 py-3 text-white`}>
        <div className="min-w-0 flex-1">
          <p className="font-display font-extrabold leading-tight">{view?.phase === 'human' && view.agent ? view.agent : (view?.botName ?? 'Assistant')}</p>
          <p className="truncate text-xs text-white/85">
            {view?.phase === 'human' ? 'Conseiller du cabinet' : view?.phase === 'queue' ? 'En attente d’un conseiller' : view?.phase === 'resolved' ? 'Demande résolue' : 'Assistant automatisé'}
            {view ? ` · ${view.reference}` : ''}
          </p>
        </div>
        {view && view.phase !== 'human' && view.phase !== 'queue' && !ended && (
          <button type="button" onClick={() => act({ type: 'human' })} disabled={busy} className="rounded-full border border-white/50 px-3 py-1 text-xs font-bold hover:bg-white/10">
            Parler à un conseiller
          </button>
        )}
        {onClose && (
          <button type="button" onClick={onClose} className="grid size-9 place-items-center rounded-full hover:bg-white/10" aria-label="Fermer l’assistance">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
      </header>

      {view?.phase === 'queue' && (
        <p className="border-b border-line bg-sky px-4 py-2 text-xs text-navy" role="status">
          Votre demande a été transmise. Un conseiller vous répondra ici, dans cette même conversation.
        </p>
      )}

      <div ref={logRef} role="log" aria-live="polite" className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-mist px-3 py-4">
        {!view && !error && <p className="text-center text-sm text-muted">Connexion…</p>}
        {msgs.map((m) => {
          const mine = m.author === 'client' || m.author === 'visitor';
          if (m.author === 'system')
            return (
              <div key={m.id} className="mx-auto max-w-[92%] rounded-xl border border-line bg-white px-3 py-2 text-center text-xs whitespace-pre-line text-muted">
                <RichText text={m.body} />
                {m.satisfaction && view?.satisfaction === null && <Stars onPick={(n) => act({ type: 'satisfaction', score: n })} />}
              </div>
            );
          return (
            <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] ${mine ? '' : 'space-y-2'}`}>
                {m.author === 'staff' && <p className="mb-0.5 text-[11px] font-semibold text-muted">{m.authorName ?? 'Conseiller'}</p>}
                <div className={`rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-line ${mine ? `${bg} rounded-br-md text-white` : 'rounded-bl-md border border-line bg-white text-ink'}`}>
                  {m.fileId && channel === 'client' ? (
                    <a href={`/espace-client/fichiers/${m.fileId}`} className="underline" target="_blank" rel="noopener noreferrer">
                      📎 {m.body.replace(/^Pièce jointe : /, '')}
                    </a>
                  ) : (
                    <RichText text={m.body} />
                  )}
                </div>
                {!!m.links?.length && (
                  <ul className="flex flex-wrap gap-1.5">
                    {m.links.map((l) => (
                      <li key={l.url}>
                        <a href={l.url} className="inline-block rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold text-brand-dark hover:bg-sky" target="_blank" rel="noopener noreferrer">
                          {l.label || 'Lien'}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {m === last && !!m.choices?.length && !ended && (
                  <div className="flex flex-wrap gap-1.5">
                    {m.choices.map((c) => (
                      <button key={c.value} type="button" disabled={busy} onClick={() => act({ type: 'choose', value: c.value })} className="rounded-full border border-brand bg-white px-3 py-1.5 text-left text-xs font-bold text-brand-dark hover:bg-sky disabled:opacity-60">
                        {c.label}
                      </button>
                    ))}
                  </div>
                )}
                {m === lastBot && !!m.suggestions?.length && msgs.length <= 2 && (
                  <div className="flex flex-wrap gap-1.5">
                    {m.suggestions.map((s) => (
                      <button key={s} type="button" disabled={busy} onClick={() => send(s)} className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-navy hover:bg-sky">
                        {s}
                      </button>
                    ))}
                  </div>
                )}
                {m.feedback !== undefined && (
                  <div className="flex items-center gap-2 text-[11px] text-muted">
                    {m.feedback === 0 ? (
                      <>
                        <span>Cette réponse vous aide-t-elle ?</span>
                        <button type="button" disabled={busy} onClick={() => act({ type: 'feedback', messageId: m.id, helpful: true }).then(() => setView((v) => (v ? { ...v, messages: v.messages.map((x) => (x.id === m.id ? { ...x, feedback: 1 } : x)) } : v)))} className="rounded-full border border-line bg-white px-2 py-0.5 font-semibold hover:bg-sky">
                          Oui
                        </button>
                        <button type="button" disabled={busy} onClick={() => act({ type: 'feedback', messageId: m.id, helpful: false }).then(() => setView((v) => (v ? { ...v, messages: v.messages.map((x) => (x.id === m.id ? { ...x, feedback: -1 } : x)) } : v)))} className="rounded-full border border-line bg-white px-2 py-0.5 font-semibold hover:bg-sky">
                          Non
                        </button>
                      </>
                    ) : (
                      <span>Merci pour votre avis.</span>
                    )}
                  </div>
                )}
                {m === last && m.actions?.includes('resolved') && view?.phase === 'bot' && (
                  <button type="button" disabled={busy} onClick={() => act({ type: 'resolved' })} className="text-[11px] font-semibold text-brand-dark underline">
                    Ma question est réglée
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {showContact && (
        <div className="border-t border-line bg-white px-3 py-2 text-xs">
          {!contactOpen ? (
            <button type="button" className="font-semibold text-brand-dark underline" onClick={() => setContactOpen(true)}>
              Être prévenu par e-mail de la réponse (facultatif)
            </button>
          ) : (
            <ContactForm busy={busy} onSubmit={async (d) => (await post({ type: 'contact', ...d, consent: true })) && setContactOpen(false)} onCancel={() => setContactOpen(false)} />
          )}
        </div>
      )}

      {error && (
        <p className="border-t border-line bg-white px-4 py-2 text-xs text-err" role="alert">
          {error}
        </p>
      )}

      {ended ? (
        <div className="border-t border-line bg-white p-3 text-center">
          <button type="button" className="btn btn-sm" onClick={() => start(true)}>
            Nouvelle conversation
          </button>
        </div>
      ) : (
        <form
          className="flex items-end gap-2 border-t border-line bg-white p-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {view?.canUpload && (
            <>
              <input ref={fileRef} type="file" className="sr-only" id={`chat-file-${channel}`} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              <label htmlFor={`chat-file-${channel}`} className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted hover:bg-mist" title="Joindre un fichier">
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M21 12.5l-8.5 8.5a5 5 0 01-7-7L14 5.5a3.3 3.3 0 014.7 4.7L10.2 18.7a1.7 1.7 0 01-2.4-2.4l7.8-7.8" />
                </svg>
                <span className="sr-only">Joindre un fichier</span>
              </label>
            </>
          )}
          <label htmlFor={`chat-input-${channel}`} className="sr-only">
            Votre message
          </label>
          <textarea
            id={`chat-input-${channel}`}
            ref={inputRef}
            rows={1}
            maxLength={2000}
            value={text}
            disabled={!view}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={pendingInput?.placeholder ?? (view?.phase === 'human' ? 'Votre message au conseiller…' : 'Posez votre question…')}
            className="max-h-32 min-h-11 flex-1 resize-none rounded-2xl border border-[#c3ccd8] px-3.5 py-2.5 text-sm focus:border-brand-dark focus:outline-none"
          />
          <button type="submit" disabled={busy || !text.trim()} className={`${bg} grid size-11 shrink-0 place-items-center rounded-full text-white disabled:opacity-50`} aria-label="Envoyer">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M4 12l16-8-6 16-2.5-6.5L4 12z" />
            </svg>
          </button>
        </form>
      )}
      <p className="bg-white px-3 pb-2 text-[10px] leading-snug text-muted">
        Assistant automatisé sans intelligence artificielle générative. Ne communiquez ni mot de passe ni coordonnées bancaires.
      </p>
    </section>
  );
}

function Stars({ onPick }: { onPick: (n: number) => void }) {
  return (
    <div className="mt-1.5 flex justify-center gap-1" role="group" aria-label="Votre satisfaction">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" onClick={() => onPick(n)} className="rounded px-1 text-lg leading-none text-amber-500 hover:scale-110" aria-label={`${n} sur 5`}>
          ★
        </button>
      ))}
    </div>
  );
}

function ContactForm({ busy, onSubmit, onCancel }: { busy: boolean; onSubmit: (d: { name: string; email: string; phone: string }) => void; onCancel: () => void }) {
  const [d, setD] = useState({ name: '', email: '', phone: '' });
  return (
    <form
      className="grid gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(d);
      }}
    >
      <input className="rounded-lg border border-line px-2 py-1.5" placeholder="Nom" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} maxLength={120} aria-label="Nom" />
      <input className="rounded-lg border border-line px-2 py-1.5" type="email" placeholder="E-mail" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} maxLength={200} aria-label="E-mail" />
      <input className="rounded-lg border border-line px-2 py-1.5" type="tel" placeholder="Téléphone (facultatif)" value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} maxLength={40} aria-label="Téléphone" />
      <p className="text-[10px] text-muted">En envoyant, vous acceptez que le cabinet utilise ces coordonnées pour répondre à cette demande.</p>
      <div className="flex gap-2">
        <button type="submit" disabled={busy || (!d.email && !d.phone)} className="btn btn-sm">
          Envoyer
        </button>
        <button type="button" className="text-xs underline" onClick={onCancel}>
          Annuler
        </button>
      </div>
    </form>
  );
}
