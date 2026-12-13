'use client';

import { useEffect, useState } from 'react';
import { QuoteLink } from '@/components/forms/QuoteLink';

/** Barre d'actions mobile, masquée lorsque le formulaire de devis est visible. */
export function MobileCtaBar({ quoteLabel, callbackLabel }: { quoteLabel: string; callbackLabel: string }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const target = document.getElementById('devis-form');
    if (!target || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(([e]) => setHidden(Boolean(e?.isIntersecting)), { threshold: 0.15 });
    io.observe(target);
    return () => io.disconnect();
  }, []);
  if (!quoteLabel && !callbackLabel) return null;
  return (
    <div
      className={`fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-(--s-line) bg-white px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] transition-transform md:hidden ${hidden ? 'translate-y-[110%]' : ''}`}
      aria-hidden={hidden}
    >
      {callbackLabel && (
        <button type="button" data-open-callback="" className="s-btn s-btn--ghost min-h-12 flex-1 px-3" tabIndex={hidden ? -1 : 0}>
          {callbackLabel}
        </button>
      )}
      {quoteLabel && <QuoteLink className="s-btn s-btn--primary min-h-12 flex-1 px-3">{quoteLabel}</QuoteLink>}
    </div>
  );
}
