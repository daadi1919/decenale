import type { Metadata } from 'next';
import { getProduct, getSettings } from '@/lib/content/queries';
import { redirectOrNotFound } from '@/lib/content/redirects';
import { buildMetadata } from '@/lib/seo/metadata';
import { serviceJsonLd } from '@/lib/seo/jsonld';
import { Sections } from '@/components/site/blocks/Sections';
import { PageHeader } from '@/components/site/ui/PageHeader';
import { productPhoto } from '@/components/site/ui/photos';
import { JsonLd } from '@/components/site/JsonLd';
import { Markdown } from '@/components/site/Markdown';
import { QuoteLink } from '@/components/forms/QuoteLink';

export const revalidate = 3600;
export const generateStaticParams = async () => [];

export async function generateMetadata(props: PageProps<'/assurance/[slug]'>): Promise<Metadata> {
  const { slug } = await props.params;
  const [settings, p] = await Promise.all([getSettings(), getProduct(slug)]);
  if (!p) return {};
  return buildMetadata(settings, { title: p.seoTitle || p.name, description: p.seoDescription || p.shortDescription, image: p.ogImage || p.image, noindex: p.noindex, path: `/assurance/${slug}` });
}

export default async function ProductPage(props: PageProps<'/assurance/[slug]'>) {
  const { slug } = await props.params;
  const [settings, p] = await Promise.all([getSettings(), getProduct(slug)]);
  if (!p) return redirectOrNotFound(`/assurance/${slug}`);
  return (
    <>
      <PageHeader
        crumbs={[{ name: 'Accueil', path: '/' }, { name: p.name, path: `/assurance/${slug}` }]}
        title={p.name}
        intro={p.shortDescription}
        image={p.image}
        fallback={productPhoto(slug)}
        actions={
          <>
            <QuoteLink className="s-btn s-btn--primary">Demander un devis</QuoteLink>
            <button type="button" data-open-callback="" className="s-btn s-btn--light">Être rappelé</button>
          </>
        }
      />
      {p.guarantees.length > 0 && (
        <section className="s-section">
          <div className="s-container grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16">
            <div>
              <h2 className="s-h2">Ce que couvre l’assurance</h2>
              <p className="mt-4 text-[0.95rem] text-(--s-muted)">Informations générales : seules les conditions générales et particulières du contrat proposé font foi.</p>
            </div>
            <dl className="border-t border-(--s-line)">
              {p.guarantees.map((g) => (
                <div key={g.title} className="grid gap-1 border-b border-(--s-line) py-5 sm:grid-cols-[minmax(0,15rem)_1fr] sm:gap-8">
                  <dt className="s-h3">{g.title}</dt>
                  <dd className="text-(--s-ink-2)">{g.description}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      )}
      {p.content && (
        <section className="s-container pb-14 md:pb-20">
          <div>
            <Markdown settings={settings}>{p.content}</Markdown>
          </div>
        </section>
      )}
      <Sections sections={p.sections} settings={settings} />
      <JsonLd data={serviceJsonLd(settings, { name: p.name, description: p.shortDescription, path: `/assurance/${slug}` })} />
    </>
  );
}
