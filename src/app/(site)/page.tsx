import type { Metadata } from 'next';
import { getPage, getSettings } from '@/lib/content/queries';
import { buildMetadata } from '@/lib/seo/metadata';
import { Sections } from '@/components/site/blocks/Sections';

export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
  const [settings, page] = await Promise.all([getSettings(), getPage('')]);
  return buildMetadata(settings, {
    title: page?.seoTitle ?? settings.seo.defaultTitle,
    description: page?.seoDescription,
    image: page?.ogImage,
    noindex: page?.noindex,
    path: '/',
  });
}

export default async function HomePage() {
  const [settings, page] = await Promise.all([getSettings(), getPage('')]);
  if (!page) {
    return (
      <div className="s-container py-20">
        <h1 className="text-3xl font-black">Site en cours de configuration</h1>
        <p className="mt-2 text-(--s-muted)">Publiez la page d’accueil depuis l’administration.</p>
      </div>
    );
  }
  return <Sections sections={page.sections} settings={settings} />;
}
