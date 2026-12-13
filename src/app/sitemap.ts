import type { MetadataRoute } from 'next';
import { getSettings, getSitemapEntries } from '@/lib/content/queries';
import { siteUrl } from '@/lib/seo/site-url';

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const settings = await getSettings();
  if (!settings.seo.allowIndexing) return [];
  const entries = await getSitemapEntries();
  return entries.map((e) => ({ url: siteUrl(e.path), lastModified: e.updatedAt }));
}
