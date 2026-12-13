'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** Fenêtre « Être rappelé » ouverte par tout élément portant data-open-callback. */
export function CallbackDialog({ title, children }: { title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest('[data-open-callback]');
      if (!el) return;
      e.preventDefault();
      ref.current?.showModal();
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="callback-title" className="s-dialog" onClick={(e) => e.target === ref.current && ref.current?.close()}>
      {/* Le formulaire affiche son propre titre : celui de la fenêtre sert aux lecteurs d'écran. */}
      <div className="flex items-center justify-end px-3 pt-3">
        <h2 id="callback-title" className="sr-only">{title}</h2>
        <button
          type="button"
          onClick={() => ref.current?.close()}
          className="relative z-10 grid size-11 cursor-pointer place-items-center rounded-md text-(--s-ink) hover:bg-(--s-stone)"
        >
          <span className="sr-only">Fermer</span>
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <div className="-mt-8 px-5 pb-6 sm:px-8 [&_legend]:pr-12">{children}</div>
    </dialog>
  );
}
