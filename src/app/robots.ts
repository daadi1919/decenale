import type { MetadataRoute } from 'next';
import { getSettings } from '@/lib/content/queries';
import { siteUrl } from '@/lib/seo/site-url';

export const revalidate = 3600;

export default async function robots(): Promise<MetadataRoute.Robots> {
  const settings = await getSettings();
  if (!settings.seo.allowIndexing) {
    return { rules: { userAgent: '*', disallow: '/' } };
  }
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/admin', '/api/'] },
    sitemap: siteUrl('/sitemap.xml'),
  };
}
