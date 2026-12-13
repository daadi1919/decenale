import type { Metadata } from 'next';
import { getProduct, getSettings } from '@/lib/content/queries';
import { redirectOrNotFound } from '@/lib/content/redirects';
import { buildMetadata } from '@/lib/seo/metadata';
import { serviceJsonLd } from '@/lib/seo/jsonld';
import { Sections } from '@/components/site/blocks/Sections';
import { Breadcrumbs } from '@/components/site/Breadcrumbs';
import { JsonLd } from '@/components/site/JsonLd';
import { Markdown } from '@/components/site/Markdown';
import { SafeImage } from '@/components/site/SafeImage';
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
      <section className="rounded-b-[28px] bg-sky sm:rounded-b-[40px]">
        <div className={`container-site grid items-center gap-8 py-8 sm:py-12 ${p.image ? 'md:grid-cols-[1fr_minmax(0,420px)]' : ''}`}>
          <div>
            <Breadcrumbs items={[{ name: 'Accueil', path: '/' }, { name: p.name, path: `/assurance/${slug}` }]} />
            <h1 className="mt-4 text-[clamp(2rem,4.3vw,3.2rem)] leading-[1.1] font-black">{p.name}</h1>
            <p className="mt-4 max-w-[60ch] text-[1.1rem]">{p.shortDescription}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <QuoteLink className="btn">Demander un devis</QuoteLink>
              <button type="button" data-open-callback="" className="btn-secondary">Être rappelé</button>
            </div>
          </div>
          {p.image && <SafeImage src={p.image} alt="" width={420} height={320} priority className="hidden h-auto w-full rounded-[28px] md:block" />}
        </div>
      </section>
      {p.guarantees.length > 0 && (
        <section className="container-site py-12 sm:py-16">
          <h2 className="text-[1.85rem] font-black">Ce que couvre l’assurance</h2>
          <div className="mt-7 grid gap-4 md:grid-cols-3">
            {p.guarantees.map((g) => (
              <div key={g.title} className="rounded-[22px] bg-mist p-[22px]">
                <h3 className="text-[1.1rem] font-extrabold">{g.title}</h3>
                <p className="mt-1 text-muted">{g.description}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm text-muted">Informations générales : seules les conditions générales et particulières du contrat proposé font foi.</p>
        </section>
      )}
      {p.content && (
        <section className="container-site pb-6">
          <div className="max-w-[72ch]">
            <Markdown settings={settings}>{p.content}</Markdown>
          </div>
        </section>
      )}
      <Sections sections={p.sections} settings={settings} />
      <JsonLd data={serviceJsonLd(settings, { name: p.name, description: p.shortDescription, path: `/assurance/${slug}` })} />
    </>
  );
}
