'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** Fenêtre « Être rappelé » ouverte par tout élément portant data-open-callback. */
export function CallbackDialog({ children }: { children: ReactNode }) {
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
    <dialog
      ref={ref}
      aria-label="Être rappelé"
      className="m-auto w-[min(480px,calc(100%-24px))] rounded-[24px] p-0 backdrop:bg-[rgb(9_20_35/0.45)]"
      onClick={(e) => e.target === ref.current && ref.current?.close()}
    >
      <div className="relative p-6 sm:p-7">
        <button
          type="button"
          onClick={() => ref.current?.close()}
          className="absolute top-3 right-3 grid size-10 cursor-pointer place-items-center rounded-full text-navy hover:bg-mist"
        >
          <span className="sr-only">Fermer</span>
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        {children}
      </div>
    </dialog>
  );
}
