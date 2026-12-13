import type { Metadata } from 'next';
import Link from 'next/link';
import { getProducts, getSettings, getTrade, getTradeCatalog } from '@/lib/content/queries';
import { redirectOrNotFound } from '@/lib/content/redirects';
import { buildMetadata } from '@/lib/seo/metadata';
import { serviceJsonLd } from '@/lib/seo/jsonld';
import { Sections } from '@/components/site/blocks/Sections';
import { Breadcrumbs } from '@/components/site/Breadcrumbs';
import { JsonLd } from '@/components/site/JsonLd';
import { Markdown } from '@/components/site/Markdown';
import { QuoteLink } from '@/components/forms/QuoteLink';
import { MascotBody } from '@/components/site/Mascot';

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
      <section className="rounded-b-[28px] bg-sky sm:rounded-b-[40px]">
        <div className="container-site grid items-end gap-8 py-8 sm:py-12 md:grid-cols-[1fr_auto]">
          <div>
            <Breadcrumbs items={[{ name: 'Accueil', path: '/' }, { name: 'Métiers', path: '/metiers' }, { name: t.name, path: `/metiers/${slug}` }]} />
            {category && <p className="mt-4 font-display text-sm font-extrabold tracking-wide text-brand uppercase">{category.name}</p>}
            <h1 className="mt-1 text-[clamp(2rem,4.3vw,3.2rem)] leading-[1.1] font-black">Assurance {t.name.toLowerCase()}</h1>
            <p className="mt-4 max-w-[60ch] text-[1.1rem]">{t.shortDescription}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <QuoteLink trade={t.name} className="btn">Devis {t.name.toLowerCase()}</QuoteLink>
              <button type="button" data-open-callback="" className="btn-secondary">Être rappelé</button>
            </div>
          </div>
          <MascotBody width={170} className="hidden md:block" />
        </div>
      </section>
      <section className="container-site grid gap-10 py-12 sm:py-16 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="max-w-[72ch]">
          <Markdown settings={settings}>{t.content}</Markdown>
        </div>
        <aside className="grid content-start gap-4">
          {products.length > 0 && (
            <div className="rounded-[22px] bg-mist p-5">
              <h2 className="text-lg font-extrabold">Les assurances</h2>
              <ul className="mt-2 grid gap-1.5">
                {products.map((p) => (
                  <li key={p.slug}><Link className="link" href={`/assurance/${p.slug}`}>{p.name}</Link></li>
                ))}
              </ul>
            </div>
          )}
          {related.length > 0 && (
            <div className="rounded-[22px] bg-mist p-5">
              <h2 className="text-lg font-extrabold">Métiers proches</h2>
              <ul className="mt-2 grid gap-1.5">
                {related.map((r) => (
                  <li key={r.slug}><Link className="link" href={`/metiers/${r.slug}`}>{r.name}</Link></li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </section>
      <Sections sections={t.sections} settings={settings} />
      <JsonLd data={serviceJsonLd(settings, { name: `Assurance ${t.name.toLowerCase()}`, description: t.shortDescription, path: `/metiers/${slug}` })} />
    </>
  );
}
