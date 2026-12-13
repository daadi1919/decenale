import Link from 'next/link';
import type { Settings } from '@/lib/settings/definitions';
import { SafeImage } from './SafeImage';

/**
 * Logo du front-office : image administrée si elle existe, sinon le nom du site
 * précédé d'un pictogramme (toiture posée sur une ligne de fondation).
 */
export function Logo({ settings, tone = 'dark' }: { settings: Settings; tone?: 'dark' | 'light' }) {
  const name = settings.site.name || 'Accueil';
  const ink = tone === 'light' ? '#ffffff' : 'var(--s-ink)';
  return (
    <Link href="/" className="flex min-h-11 items-center gap-2.5" aria-label={`${name}, accueil`}>
      {settings.site.logo ? (
        <SafeImage src={settings.site.logo} alt="" width={40} height={40} className="h-10 w-auto" priority />
      ) : (
        <svg viewBox="0 0 40 40" className="size-9 flex-none sm:size-10" aria-hidden="true">
          <rect width="40" height="40" rx="6" fill={tone === 'light' ? 'rgb(255 255 255 / 0.08)' : 'var(--s-ink)'} />
          <path d="M9 21.5 20 12l11 9.5" fill="none" stroke="var(--s-signal)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M13 28.5h14" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" />
        </svg>
      )}
      <span aria-hidden="true" className="text-[1.1rem] leading-none font-extrabold tracking-[-0.02em] whitespace-nowrap sm:text-[1.3rem]" style={{ color: ink }}>
        {name}
      </span>
    </Link>
  );
}
