'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * Lien vers le devis : si un formulaire est présent sur la page, il y fait défiler
 * et pré-sélectionne le métier ; sinon il ouvre /devis?metier=…
 */
export function QuoteLink({ trade, className, children }: { trade?: string; className?: string; children: ReactNode }) {
  const href = trade ? `/devis?metier=${encodeURIComponent(trade)}` : '/devis';
  return (
    <Link
      href={href}
      className={className}
      onClick={(e) => {
        if (!document.getElementById('devis-form')) return;
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('md:prefill', { detail: { trade, formKey: 'devis' } }));
      }}
    >
      {children}
    </Link>
  );
}
