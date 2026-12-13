import type { Metadata } from 'next';
import Link from 'next/link';
import { getProducts, getSettings, getTrade, getTradeCatalog } from '@/lib/content/queries';
import { redirectOrNotFound } from '@/lib/content/redirects';
import { buildMetadata } from '@/lib/seo/metadata';
import { serviceJsonLd } from '@/lib/seo/jsonld';
import { Sections } from '@/components/site/blocks/Sections';
import { PageHeader } from '@/components/site/ui/PageHeader';
import { tradePhoto } from '@/components/site/ui/photos';
import { JsonLd } from '@/components/site/JsonLd';
import { Markdown } from '@/components/site/Markdown';
import { QuoteLink } from '@/components/forms/QuoteLink';

export const revalidate = 3600;
export const generateStaticParams = async () => [];

export async function generateMetadata(props: PageProps<'/metiers/[slug]'>): Promise<Metadata> {
  const { slug } = await props.params;
  const [settings, t] = await Promise.all([getSettings(), getTrade(slug)]);
  if (!t) return {};
  return buildMetadata(settings, {
    title: t.seoTitle || `Assurance décennale et RC Pro ${t.name.toLowerCase()}`,
    description: t.seoDescription || t.shortDescription,
    image: t.ogImage || t.image,
    noindex: t.noindex,
    path: `/metiers/${slug}`,
  });
}

export default async function TradePage(props: PageProps<'/metiers/[slug]'>) {
  const { slug } = await props.params;
  const [settings, t, catalog, products] = await Promise.all([getSettings(), getTrade(slug), getTradeCatalog(), getProducts()]);
  if (!t) return redirectOrNotFound(`/metiers/${slug}`);
  const category = catalog.categories.find((c) => c.id === t.categoryId);
  const related = catalog.trades.filter((x) => x.categoryId === t.categoryId && x.slug !== t.slug).slice(0, 6);
  return (
    <>
      <PageHeader
        crumbs={[{ name: 'Accueil', path: '/' }, { name: 'Métiers', path: '/metiers' }, { name: t.name, path: `/metiers/${slug}` }]}
        kicker={category?.name}
        title={`Assurance ${t.name.toLowerCase()}`}
        intro={t.shortDescription}
        image={t.image}
        fallback={tradePhoto(slug)}
        actions={
          <>
            <QuoteLink trade={t.name} className="s-btn s-btn--primary">Devis {t.name.toLowerCase()}</QuoteLink>
            <button type="button" data-open-callback="" className="s-btn s-btn--light">Être rappelé</button>
          </>
        }
      />
      <section className="s-section">
        <div className="s-container grid gap-12 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-20">
          <div>
            <Markdown settings={settings}>{t.content}</Markdown>
          </div>
          <aside className="grid content-start gap-10 lg:sticky lg:top-28 lg:self-start">
            {products.length > 0 && (
              <nav aria-labelledby="aside-offres">
                <h2 id="aside-offres" className="border-b-2 border-(--s-ink) pb-2 text-[1.05rem] font-bold">Les assurances</h2>
                <ul>
                  {products.map((p) => (
                    <li key={p.slug} className="border-b border-(--s-line)">
                      <Link className="flex min-h-12 items-center font-semibold text-(--s-ink) underline-offset-4 hover:underline" href={`/assurance/${p.slug}`}>{p.name}</Link>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
            {related.length > 0 && (
              <nav aria-labelledby="aside-metiers">
                <h2 id="aside-metiers" className="border-b-2 border-(--s-ink) pb-2 text-[1.05rem] font-bold">Métiers proches</h2>
                <ul>
                  {related.map((r) => (
                    <li key={r.slug} className="border-b border-(--s-line)">
                      <Link className="flex min-h-12 items-center font-semibold text-(--s-ink) underline-offset-4 hover:underline" href={`/metiers/${r.slug}`}>{r.name}</Link>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
          </aside>
        </div>
      </section>
      <Sections sections={t.sections} settings={settings} />
      <JsonLd data={serviceJsonLd(settings, { name: `Assurance ${t.name.toLowerCase()}`, description: t.shortDescription, path: `/metiers/${slug}` })} />
    </>
  );
}
