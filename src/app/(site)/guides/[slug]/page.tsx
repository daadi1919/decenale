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
      <header className="s-hero">
        <div className="s-container pt-8 pb-12 lg:pt-10 lg:pb-16">
          <div className="text-[#c4cdcd]">
            <Breadcrumbs items={[{ name: 'Accueil', path: '/' }, { name: 'Guides', path: '/guides' }, { name: a.title, path: `/guides/${slug}` }]} />
          </div>
          <div className="max-w-[46rem]">
            <h1 className="s-h1 mt-8 lg:mt-12">{a.title}</h1>
            {a.excerpt && <p className="s-lead mt-5">{a.excerpt}</p>}
            <p className="mt-6 flex flex-wrap gap-x-5 gap-y-1 text-[0.9rem] text-[#b9c3c4]">
              {a.authorName && <span>{a.authorName}</span>}
              <span>Publié le <time dateTime={a.publishedAt}>{date(a.publishedAt)}</time></span>
              {a.updatedAt.slice(0, 10) !== a.publishedAt.slice(0, 10) && <span>Mis à jour le <time dateTime={a.updatedAt}>{date(a.updatedAt)}</time></span>}
            </p>
          </div>
        </div>
      </header>
      <div className="s-container py-12 md:py-16">
        <div className="mx-auto max-w-[46rem]">
          {a.coverImage && <SafeImage src={a.coverImage} alt="" width={860} height={480} priority className="mb-10 h-auto w-full rounded-[var(--s-radius-lg)]" sizes="(min-width: 860px) 736px, 100vw" />}
          <Markdown settings={settings}>{a.content}</Markdown>
          <aside className="mt-14 grid gap-5 rounded-[var(--s-radius-lg)] bg-(--s-ink) p-7 text-[#d5dcdc] sm:grid-cols-[1fr_auto] sm:items-end sm:p-9">
            <div>
              <h2 className="text-[1.5rem] leading-tight font-extrabold text-white">Besoin d’une attestation ?</h2>
              <p className="mt-2">Un conseiller étudie votre dossier et vous rappelle.</p>
            </div>
            <QuoteLink className="s-btn s-btn--primary">Faire mon devis</QuoteLink>
          </aside>
        </div>
      </div>
      <JsonLd data={articleJsonLd(settings, { title: a.title, description: a.excerpt, path: `/guides/${slug}`, publishedAt: a.publishedAt, updatedAt: a.updatedAt, image: a.coverImage })} />
    </article>
  );
}
