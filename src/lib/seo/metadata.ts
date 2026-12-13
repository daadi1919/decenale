import type { Metadata } from 'next';
import type { Settings } from '@/lib/settings/definitions';
import { siteUrl } from './site-url';

export function buildMetadata(
  settings: Settings,
  opts: { title?: string | null; description?: string | null; path: string; image?: string | null; noindex?: boolean; type?: 'website' | 'article' },
): Metadata {
  const title = opts.title?.trim() || settings.seo.defaultTitle || settings.site.name;
  const description = opts.description?.trim() || settings.seo.defaultDescription || undefined;
  const image = opts.image || settings.seo.ogImage || undefined;
  const index = settings.seo.allowIndexing && !opts.noindex;
  return {
    title,
    description,
    alternates: { canonical: siteUrl(opts.path) },
    robots: index ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: {
      type: opts.type ?? 'website',
      locale: 'fr_FR',
      siteName: settings.site.name || undefined,
      title,
      description,
      url: siteUrl(opts.path),
      images: image ? [{ url: image }] : undefined,
    },
    twitter: { card: image ? 'summary_large_image' : 'summary', title, description, images: image ? [image] : undefined },
  };
}
