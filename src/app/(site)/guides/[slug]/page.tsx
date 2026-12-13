import type { Metadata } from 'next';
import { getArticle, getSettings } from '@/lib/content/queries';
import { redirectOrNotFound } from '@/lib/content/redirects';
import { buildMetadata } from '@/lib/seo/metadata';
import { articleJsonLd } from '@/lib/seo/jsonld';
import { Breadcrumbs } from '@/components/site/Breadcrumbs';
import { JsonLd } from '@/components/site/JsonLd';
import { Markdown } from '@/components/site/Markdown';
import { SafeImage } from '@/components/site/SafeImage';
import { QuoteLink } from '@/components/forms/QuoteLink';

export const revalidate = 3600;
export const generateStaticParams = async () => [];

export async function generateMetadata(props: PageProps<'/guides/[slug]'>): Promise<Metadata> {
  const { slug } = await props.params;
  const [settings, a] = await Promise.all([getSettings(), getArticle(slug)]);
  if (!a) return {};
  return buildMetadata(settings, { title: a.seoTitle || a.title, description: a.seoDescription || a.excerpt, image: a.ogImage || a.coverImage, noindex: a.noindex, path: `/guides/${slug}`, type: 'article' });
}

export default async function ArticlePage(props: PageProps<'/guides/[slug]'>) {
  const { slug } = await props.params;
  const [settings, a] = await Promise.all([getSettings(), getArticle(slug)]);
  if (!a) return redirectOrNotFound(`/guides/${slug}`);
  const date = (d: string) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <article>
      <header className="rounded-b-[28px] bg-sky sm:rounded-b-[40px]">
        <div className="container-site max-w-[860px] py-8 sm:py-12">
          <Breadcrumbs items={[{ name: 'Accueil', path: '/' }, { name: 'Guides', path: '/guides' }, { name: a.title, path: `/guides/${slug}` }]} />
          <h1 className="mt-4 text-[clamp(1.9rem,4vw,2.8rem)] leading-[1.12] font-black">{a.title}</h1>
          {a.excerpt && <p className="mt-4 text-[1.1rem]">{a.excerpt}</p>}
          <p className="mt-4 text-sm text-muted">
            {a.authorName && <>{a.authorName} · </>}Publié le <time dateTime={a.publishedAt}>{date(a.publishedAt)}</time>
            {a.updatedAt.slice(0, 10) !== a.publishedAt.slice(0, 10) && <> · Mis à jour le <time dateTime={a.updatedAt}>{date(a.updatedAt)}</time></>}
          </p>
        </div>
      </header>
      <div className="container-site max-w-[860px] py-10 sm:py-14">
        {a.coverImage && <SafeImage src={a.coverImage} alt="" width={860} height={480} priority className="mb-8 h-auto w-full rounded-[22px]" sizes="(min-width: 860px) 860px, 100vw" />}
        <Markdown settings={settings}>{a.content}</Markdown>
        <div className="mt-12 rounded-[24px] bg-brand p-7 text-white">
          <h2 className="text-2xl font-black text-white">Besoin d’une attestation ?</h2>
          <p className="mt-1 text-[#e3f0ff]">Un conseiller étudie votre dossier et vous rappelle.</p>
          <QuoteLink className="btn mt-4 border-white bg-white text-navy hover:bg-sky">Faire mon devis</QuoteLink>
        </div>
      </div>
      <JsonLd data={articleJsonLd(settings, { title: a.title, description: a.excerpt, path: `/guides/${slug}`, publishedAt: a.publishedAt, updatedAt: a.updatedAt, image: a.coverImage })} />
    </article>
  );
}
