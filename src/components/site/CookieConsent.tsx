'use client';

import { useCallback, useEffect, useState } from 'react';

type Choice = 'granted' | 'denied';
const COOKIE = 'md_consent';
const MAX_AGE = 60 * 60 * 24 * 182; // ~6 mois (recommandation CNIL)

function readChoice(): Choice | null {
  const m = document.cookie.match(/(?:^|; )md_consent=(granted|denied)/);
  return (m?.[1] as Choice) ?? null;
}

function loadAnalytics(provider: string, ga4Id: string, plausibleDomain: string) {
  if (document.getElementById('md-analytics')) return;
  const s = document.createElement('script');
  s.id = 'md-analytics';
  s.async = true;
  if (provider === 'ga4' && /^G-[A-Z0-9]+$/.test(ga4Id)) {
    s.src = `https://www.googletagmanager.com/gtag/js?id=${ga4Id}`;
    const w = window as unknown as { dataLayer: unknown[]; gtag: (...a: unknown[]) => void };
    w.dataLayer = w.dataLayer || [];
    w.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      w.dataLayer.push(arguments);
    };
    w.gtag('js', new Date());
    w.gtag('config', ga4Id, { anonymize_ip: true });
  } else if (provider === 'plausible' && plausibleDomain) {
    s.src = 'https://plausible.io/js/script.js';
    s.dataset.domain = plausibleDomain;
  } else {
    return;
  }
  document.head.appendChild(s);
}

/**
 * Bandeau de consentement : affiché seulement si un outil de mesure est configuré.
 * Aucun script tiers n'est chargé avant l'accord. « Refuser » est aussi simple qu'« Accepter ».
 */
export function CookieConsent({ provider, ga4Id, plausibleDomain, text }: { provider: string; ga4Id: string; plausibleDomain: string; text: string }) {
  const [open, setOpen] = useState(false);
  const enabled = provider !== 'none';

  useEffect(() => {
    if (!enabled) return;
    const choice = readChoice();
    if (choice === 'granted') loadAnalytics(provider, ga4Id, plausibleDomain);
    else if (!choice) setOpen(true);
  }, [enabled, provider, ga4Id, plausibleDomain]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest('[data-open-consent]');
      if (!el) return;
      e.preventDefault();
      setOpen(true);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  const decide = useCallback(
    (choice: Choice) => {
      const secure = location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `${COOKIE}=${choice}; Max-Age=${MAX_AGE}; Path=/; SameSite=Lax${secure}`;
      setOpen(false);
      if (choice === 'granted') loadAnalytics(provider, ga4Id, plausibleDomain);
      else if (document.getElementById('md-analytics')) location.reload();
    },
    [provider, ga4Id, plausibleDomain],
  );

  if (!open) return null;
  return (
    <div role="dialog" aria-modal="false" aria-labelledby="consent-title" className="s-panel fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl border border-(--s-line) p-5 sm:bottom-5">
      <h2 id="consent-title" className="text-lg font-bold">Cookies</h2>
      {enabled ? (
        <>
          <p className="mt-1 text-sm text-(--s-muted)">{text}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="s-btn s-btn--ghost s-btn--sm flex-1" onClick={() => decide('denied')}>Refuser</button>
            <button type="button" className="s-btn s-btn--primary s-btn--sm flex-1" onClick={() => decide('granted')}>Accepter</button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-1 text-sm text-(--s-muted)">Ce site n’utilise que des cookies nécessaires à son fonctionnement : aucun choix n’est requis.</p>
          <button type="button" className="s-btn s-btn--primary s-btn--sm mt-4" onClick={() => setOpen(false)}>Fermer</button>
        </>
      )}
    </div>
  );
}
