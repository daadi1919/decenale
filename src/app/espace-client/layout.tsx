import type { Metadata } from 'next';
import Link from 'next/link';
import { getSettings } from '@/lib/content/queries';
import { Logo } from '@/components/site/Logo';

export const metadata: Metadata = {
  title: 'Espace client',
  robots: { index: false, follow: false },
};

/** Cadre de l'espace client : identité visuelle du site, sans les éléments commerciaux. */
export default async function EspaceClientLayout({ children }: { children: React.ReactNode }) {
  const settings = await getSettings();
  return (
    <>
      <a href="#contenu" className="sr-only z-50 bg-navy px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        Aller au contenu
      </a>
      <header className="border-b border-line bg-white">
        <div className="container-site flex items-center justify-between gap-3 py-3">
          <Logo settings={settings} idSuffix="ec" />
          <span className="rounded-full bg-sky px-3 py-1 font-display text-sm font-bold text-navy">Espace client</span>
        </div>
      </header>
      <main id="contenu" className="flex-1 bg-mist">
        {children}
      </main>
      <footer className="border-t border-line bg-white py-4 text-center text-sm text-muted">
        <Link href="/" className="hover:text-navy">
          Retour au site {settings.site.name}
        </Link>
      </footer>
    </>
  );
}
