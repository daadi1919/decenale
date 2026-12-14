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

const DEFAULT_TEXT =
  'Nous utilisons des cookies nécessaires au bon fonctionnement du site. Avec votre accord, nous mesurons aussi l’audience, de façon anonyme, pour l’améliorer.';

/**
 * Bandeau de consentement discret : petite carte en bas à gauche (pleine largeur sur mobile,
 * au-dessus de la barre d'actions). Aucun script tiers n'est chargé avant l'accord ;
 * « Refuser » est aussi simple qu'« Accepter » (recommandations CNIL). Le choix est conservé 6 mois.
 */
export function CookieConsent({ provider, ga4Id, plausibleDomain, text }: { provider: string; ga4Id: string; plausibleDomain: string; text: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const choice = readChoice();
    if (choice === 'granted') loadAnalytics(provider, ga4Id, plausibleDomain);
    else if (!choice) {
      // Laisse la page s'afficher avant de proposer le choix.
      const t = window.setTimeout(() => setOpen(true), 600);
      return () => window.clearTimeout(t);
    }
  }, [provider, ga4Id, plausibleDomain]);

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
    <section
      role="region"
      aria-labelledby="consent-title"
      className="fixed inset-x-3 bottom-[84px] z-40 animate-rise rounded-2xl border border-line bg-white/95 p-4 shadow-card backdrop-blur motion-reduce:animate-none sm:inset-x-auto sm:bottom-5 sm:left-5 sm:w-[380px]"
    >
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-mist text-xl">
          🍪
        </span>
        <div className="min-w-0">
          <h2 id="consent-title" className="text-base font-black leading-tight">
            Un petit cookie ?
          </h2>
          <p className="mt-1 line-clamp-3 text-[13px] leading-snug text-muted" title={text.trim() || DEFAULT_TEXT}>
            {text.trim() || DEFAULT_TEXT}
          </p>
          <a href="/cookies" className="mt-1 inline-block text-[13px] font-semibold text-brand underline-offset-2 hover:underline">
            En savoir plus
          </a>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn-secondary btn-sm min-h-10 flex-1" onClick={() => decide('denied')}>
          Refuser
        </button>
        <button type="button" className="btn btn-sm min-h-10 flex-1" onClick={() => decide('granted')}>
          Accepter
        </button>
      </div>
    </section>
  );
}
