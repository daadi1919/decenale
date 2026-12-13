import type { Metadata } from 'next';
import { getPage, getSettings } from '@/lib/content/queries';
import { redirectOrNotFound } from '@/lib/content/redirects';
import { buildMetadata } from '@/lib/seo/metadata';
import { breadcrumbJsonLd } from '@/lib/seo/jsonld';
import { Sections } from '@/components/site/blocks/Sections';
import { JsonLd } from '@/components/site/JsonLd';

export const revalidate = 3600;
export const generateStaticParams = async () => [];

const toSlug = (parts: string[]) => parts.map((p) => decodeURIComponent(p)).join('/');

export async function generateMetadata(props: PageProps<'/[...slug]'>): Promise<Metadata> {
  const slug = toSlug((await props.params).slug);
  const [settings, page] = await Promise.all([getSettings(), getPage(slug)]);
  if (!page) return {};
  return buildMetadata(settings, {
    title: page.seoTitle || page.title,
    description: page.seoDescription,
    image: page.ogImage,
    noindex: page.noindex,
    path: `/${slug}`,
  });
}

export default async function CmsPage(props: PageProps<'/[...slug]'>) {
  const slug = toSlug((await props.params).slug);
  const [settings, page] = await Promise.all([getSettings(), getPage(slug)]);
  if (!page) return redirectOrNotFound(`/${slug}`);

  const hasHero = page.sections.some((s) => s.type === 'hero' && !s.hidden);
  return (
    <>
      {!hasHero && (
        <section className="rounded-b-[28px] bg-sky sm:rounded-b-[40px]">
          <div className="container-site py-10 sm:py-14">
            <h1 className="text-[clamp(2rem,4.3vw,3rem)] leading-[1.1] font-black">{page.title}</h1>
          </div>
        </section>
      )}
      <Sections sections={page.sections} settings={settings} />
      <JsonLd data={breadcrumbJsonLd([{ name: 'Accueil', path: '/' }, { name: page.title, path: `/${slug}` }])} />
    </>
  );
}
