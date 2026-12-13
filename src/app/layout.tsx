import type { Metadata, Viewport } from 'next';
import { Figtree, Nunito } from 'next/font/google';
import { siteUrl } from '@/lib/seo/site-url';
import './globals.css';

const figtree = Figtree({ subsets: ['latin'], variable: '--font-figtree', display: 'swap' });
const nunito = Nunito({ subsets: ['latin'], variable: '--font-nunito', display: 'swap', weight: ['600', '700', '800', '900'] });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl('/')),
};

export const viewport: Viewport = {
  themeColor: '#14335c',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${figtree.variable} ${nunito.variable}`}>
      <body className="flex min-h-dvh flex-col">{children}</body>
    </html>
  );
}
