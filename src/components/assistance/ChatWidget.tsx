'use client';

import { useEffect, useState } from 'react';
import { ChatPanel } from './ChatPanel';

/**
 * Bouton flottant de l'assistance sur le site public. La conversation n'est créée qu'à la
 * première ouverture (aucun cookie déposé avant) et reprend après rechargement de la page.
 */
export function ChatWidget({ label, accent, position }: { label: string; accent: 'brand' | 'navy'; position: 'right' | 'left' }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    // Réouverture automatique si une conversation était ouverte dans cet onglet.
    if (sessionStorage.getItem('md-chat-open') === '1') {
      setOpen(true);
      setMounted(true);
    }
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const toggle = (v: boolean) => {
    setOpen(v);
    if (v) setMounted(true);
    sessionStorage.setItem('md-chat-open', v ? '1' : '0');
  };
  const side = position === 'left' ? 'left-4 sm:left-6' : 'right-4 sm:right-6';
  const bg = accent === 'navy' ? 'bg-navy hover:bg-navy-dark' : 'bg-brand hover:bg-brand-dark';

  return (
    <>
      {mounted && (
        <div
          className={`fixed z-40 ${side} bottom-36 flex h-[min(640px,calc(100dvh-14rem))] w-[calc(100vw-2rem)] max-w-[400px] flex-col overflow-hidden rounded-3xl border border-line shadow-2xl sm:bottom-24 sm:h-[min(640px,calc(100dvh-8rem))] ${open ? '' : 'hidden'}`}
          role="dialog"
          aria-modal="false"
          aria-label={label}
        >
          <ChatPanel channel="public" accent={accent} onClose={() => toggle(false)} className="h-full" title={label} />
        </div>
      )}
      <button
        type="button"
        onClick={() => toggle(!open)}
        aria-expanded={open}
        className={`fixed z-40 ${side} bottom-20 flex min-h-12 items-center gap-2 rounded-full px-4 font-display font-extrabold text-white shadow-lg transition-colors sm:bottom-6 ${bg}`}
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 5h16v11H9l-5 4V5z" />}
        </svg>
        <span className={open ? 'sr-only' : 'hidden sm:inline'}>{open ? 'Fermer l’assistance' : label}</span>
        {!open && <span className="sr-only sm:hidden">{label}</span>}
      </button>
    </>
  );
}
