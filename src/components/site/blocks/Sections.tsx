import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Section } from '@/lib/blocks/types';
import type { Settings } from '@/lib/settings/definitions';
import { getArticles, getFaq, getProducts, getTestimonials, getTradeCatalog } from '@/lib/content/queries';
import { faqJsonLd } from '@/lib/seo/jsonld';
import { Emphasis, Markdown } from '@/components/site/Markdown';
import { MascotBody } from '@/components/site/Mascot';
import { JsonLd } from '@/components/site/JsonLd';
import { SafeImage } from '@/components/site/SafeImage';
import { QuoteLink } from '@/components/forms/QuoteLink';
import { FormBlock } from './FormBlock';
import { safeHref } from '@/lib/security/safe-href';

type D = Record<string, unknown>;
const txt = (d: D, k: string) => (typeof d[k] === 'string' ? (d[k] as string) : '');
const list = <T,>(d: D, k: string) => (Array.isArray(d[k]) ? (d[k] as T[]) : []);
const flag = (d: D, k: string) => d[k] === true;

function SectionHeading({ d, center = false }: { d: D; center?: boolean }) {
  const title = txt(d, 'title');
  const intro = txt(d, 'intro');
  if (!title && !intro) return null;
  return (
    <div className={center ? 'mx-auto max-w-2xl text-center' : ''}>
      {title && <h2 className="text-[1.85rem] leading-tight font-black tracking-tight">{title}</h2>}
      {intro && <p className="mt-2 max-w-[60ch] text-muted">{intro}</p>}
    </div>
  );
}

function Wrap({ children, tone = 'white', id }: { children: ReactNode; tone?: 'white' | 'mist'; id?: string }) {
  return (
    <section id={id} className={tone === 'mist' ? 'bg-mist' : ''}>
      <div className="container-site py-12 sm:py-16">{children}</div>
    </section>
  );
}

function CtaButtons({ d }: { d: D }) {
  const p = { label: txt(d, 'primaryLabel'), href: safeHref(txt(d, 'primaryHref'), '') };
  const s = { label: txt(d, 'secondaryLabel'), href: safeHref(txt(d, 'secondaryHref'), '') };
  if (!p.label && !s.label) return null;
  return (
    <div className="mt-7 flex flex-wrap gap-3">
      {p.label && p.href && (p.href === '/devis' ? <QuoteLink className="btn">{p.label}</QuoteLink> : <Link href={p.href} className="btn">{p.label}</Link>)}
      {s.label && s.href && <Link href={s.href} className="btn-secondary">{s.label}</Link>}
    </div>
  );
}

/* ───────── Blocs ───────── */

async function Hero({ d }: { d: D }) {
  const withForm = flag(d, 'showQuoteForm');
  const bullets = list<string>(d, 'bullets').filter(Boolean);
  const image = txt(d, 'image');
  const mascot = flag(d, 'showMascot') && !image;
  const bubbleTitle = txt(d, 'bubbleTitle');
  const bubbleText = txt(d, 'bubbleText');

  const titleBlock = (
    <div>
      {txt(d, 'eyebrow') && <p className="mb-2 font-display text-sm font-extrabold tracking-wide text-brand uppercase">{txt(d, 'eyebrow')}</p>}
      <h1 className="text-[clamp(2rem,4.3vw,3.2rem)] leading-[1.1] font-black tracking-[-0.015em]">{txt(d, 'title')}</h1>
      {txt(d, 'subtitle') && (
        <p className="mt-4 max-w-[34ch] text-[1.15rem] text-ink">
          <Emphasis text={txt(d, 'subtitle')} />
        </p>
      )}
      {bullets.length > 0 && (
        <ul className="mt-6 grid gap-3">
          {bullets.map((b) => (
            <li key={b} className="flex items-start gap-2.5 font-semibold text-navy">
              <span aria-hidden="true" className="mt-0.5 grid size-[22px] flex-none place-items-center rounded-full bg-navy text-white">
                <svg viewBox="0 0 22 22" className="size-[22px]" fill="none" stroke="currentColor" strokeWidth="2.4">
                  <path d="M6 11.5l3.5 3.5L16 8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              {b}
            </li>
          ))}
        </ul>
      )}
      {!withForm && <CtaButtons d={d} />}
    </div>
  );

  const visual = image ? (
    <SafeImage src={image} alt={txt(d, 'imageAlt')} width={560} height={420} priority className="h-auto w-full rounded-[28px] object-cover" sizes="(min-width: 920px) 500px, 100vw" />
  ) : mascot ? (
    <div className="flex items-end gap-1.5">
      <MascotBody width={210} className="h-auto w-[130px] flex-none animate-rise sm:w-[210px]" />
      {(bubbleTitle || bubbleText) && (
        <p className="relative mb-[60px] rounded-[22px] bg-white px-4 py-3 text-[0.92rem] shadow-soft before:absolute before:bottom-[22px] before:-left-[9px] before:size-5 before:rotate-45 before:rounded-[4px] before:bg-white sm:mb-[110px] sm:px-5 sm:py-4 sm:text-base">
          {bubbleTitle && <b className="block font-display text-[1.1rem] text-navy">{bubbleTitle}</b>}
          {bubbleText}
        </p>
      )}
    </div>
  ) : null;

  if (withForm) {
    return (
      <section className="rounded-b-[28px] bg-sky sm:rounded-b-[40px]">
        <div className="container-site grid gap-6 pt-6 pb-8 md:pt-10 md:pb-12 min-[920px]:grid-cols-[minmax(0,1fr)_minmax(0,500px)] min-[920px]:gap-x-14 min-[920px]:gap-y-7">
          <div className="min-[920px]:col-start-1 min-[920px]:row-start-1">{titleBlock}</div>
          <div className="rounded-[28px] bg-white p-5 shadow-card sm:p-[30px] min-[920px]:col-start-2 min-[920px]:row-span-2 min-[920px]:row-start-1">
            <FormBlock formKey={txt(d, 'formKey') || 'devis'} />
          </div>
          {visual && <div className="flex justify-center self-end min-[920px]:col-start-1 min-[920px]:row-start-2 min-[920px]:justify-start">{visual}</div>}
        </div>
      </section>
    );
  }
  return (
    <section className="rounded-b-[28px] bg-sky sm:rounded-b-[40px]">
      <div className={`container-site grid items-center gap-8 py-10 sm:py-14 ${visual ? 'md:grid-cols-[minmax(0,1fr)_auto]' : ''}`}>
        {titleBlock}
        {visual && <div className="hidden md:block">{visual}</div>}
      </div>
    </section>
  );
}

function Highlights({ d }: { d: D }) {
  const items = list<{ title: string; text: string }>(d, 'items');
  if (!items.length) return null;
  return (
    <div className="container-site pt-8">
      <ul className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {items.map((it) => (
          <li key={it.title} className="rounded-[20px] bg-mist p-3.5 sm:p-[18px]">
            <b className="block font-display text-[1.08rem] leading-tight font-black text-brand sm:text-[1.25rem]">{it.title}</b>
            <span className="text-[0.92rem] text-muted">{it.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

async function TradesGrid({ d }: { d: D }) {
  const { categories, trades } = await getTradeCatalog();
  const shown = flag(d, 'onlyHome') ? trades.filter((t) => t.showOnHome) : trades;
  const toQuote = txt(d, 'linkTo') === 'quote';
  const pill =
    'flex min-h-[60px] items-center justify-center rounded-full border-2 border-line bg-white px-3 py-2 text-center font-display font-extrabold text-navy transition hover:-translate-y-0.5 hover:border-brand hover:bg-brand hover:text-white';
  const item = (t: { slug: string; name: string }) =>
    toQuote ? (
      <QuoteLink trade={t.name} className={pill}>
        {t.name}
      </QuoteLink>
    ) : (
      <Link href={`/metiers/${t.slug}`} className={pill}>
        {t.name}
      </Link>
    );
  const other = flag(d, 'showOther') ? (
    <li>
      <QuoteLink className={pill}>Autre métier</QuoteLink>
    </li>
  ) : null;
  const grid = 'mt-7 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5';

  const grouped = !flag(d, 'onlyHome') && categories.length > 0;
  return (
    <Wrap>
      <SectionHeading d={d} />
      {grouped ? (
        <>
          {categories.map((c) => {
            const inCat = shown.filter((t) => t.categoryId === c.id);
            if (!inCat.length) return null;
            return (
              <div key={c.id} className="mt-8">
                <h3 className="text-xl font-extrabold">{c.name}</h3>
                {c.description && <p className="text-muted">{c.description}</p>}
                <ul className={grid.replace('mt-7', 'mt-4')}>{inCat.map((t) => <li key={t.slug}>{item(t)}</li>)}</ul>
              </div>
            );
          })}
          {shown.some((t) => !t.categoryId) && (
            <ul className={grid}>{shown.filter((t) => !t.categoryId).map((t) => <li key={t.slug}>{item(t)}</li>)}</ul>
          )}
        </>
      ) : (
        <ul className={grid}>
          {shown.map((t) => (
            <li key={t.slug}>{item(t)}</li>
          ))}
          {other}
        </ul>
      )}
    </Wrap>
  );
}

function Features({ d }: { d: D }) {
  const items = list<{ title: string; text: string }>(d, 'items');
  return (
    <Wrap tone="mist">
      <SectionHeading d={d} />
      <div className="mt-7 grid gap-3.5 md:grid-cols-2">
        {items.map((it) => (
          <div key={it.title} className="rounded-[22px] bg-white p-[22px] shadow-soft">
            <h3 className="mb-1 text-[1.15rem] font-extrabold">{it.title}</h3>
            <p className="text-muted">{it.text}</p>
          </div>
        ))}
      </div>
    </Wrap>
  );
}

function Steps({ d }: { d: D }) {
  const items = list<{ title: string; text: string }>(d, 'items');
  return (
    <Wrap>
      <SectionHeading d={d} />
      <ol className="mt-7 grid gap-4 md:grid-cols-3">
        {items.map((it, i) => (
          <li key={it.title} className="rounded-[22px] bg-mist p-[22px]">
            <span aria-hidden="true" className="mb-3 grid size-[34px] place-items-center rounded-full bg-brand font-display font-extrabold text-white">
              {i + 1}
            </span>
            <h3 className="text-[1.1rem] font-extrabold">{it.title}</h3>
            <p className="text-muted">{it.text}</p>
          </li>
        ))}
      </ol>
    </Wrap>
  );
}

function Checklist({ d }: { d: D }) {
  const items = list<string>(d, 'items').filter(Boolean);
  return (
    <div className="container-site pb-12 sm:pb-16">
      <div className="rounded-[22px] bg-sky p-6 sm:p-[26px]">
        {txt(d, 'title') && <h2 className="font-display text-[1.15rem] font-extrabold">{txt(d, 'title')}</h2>}
        <ul className="mt-3 mb-2.5 list-disc pl-5 sm:columns-2 sm:gap-9">
          {items.map((it) => (
            <li key={it} className="mb-1">{it}</li>
          ))}
        </ul>
        {txt(d, 'note') && <p className="text-sm text-muted">{txt(d, 'note')}</p>}
      </div>
    </div>
  );
}

async function Faq({ d }: { d: D }) {
  const all = await getFaq(txt(d, 'group') || undefined);
  const limit = Number(d.limit) || 0;
  const items = limit > 0 ? all.slice(0, limit) : all;
  if (!items.length) return null;
  return (
    <Wrap tone="mist">
      <div className="max-w-[760px]">
        <SectionHeading d={d} />
        <div className="mt-6">
          {items.map((q) => (
            <details key={q.id} className="group mb-2.5 rounded-2xl bg-white px-5">
              <summary className="relative cursor-pointer list-none py-[17px] pr-9 font-display font-extrabold text-navy [&::-webkit-details-marker]:hidden">
                {q.question}
                <span aria-hidden="true" className="absolute top-3 right-1 text-2xl font-medium group-open:hidden">+</span>
                <span aria-hidden="true" className="absolute top-3 right-1 hidden text-2xl font-medium group-open:inline">–</span>
              </summary>
              <p className="mb-[18px] text-muted">{q.answer}</p>
            </details>
          ))}
        </div>
      </div>
      <JsonLd data={faqJsonLd(items)} />
    </Wrap>
  );
}

function Cta({ d }: { d: D }) {
  const href = safeHref(txt(d, 'buttonHref'), '/devis');
  const label = txt(d, 'buttonLabel');
  return (
    <div className="container-site py-12 sm:py-16">
      <div className="flex flex-wrap items-center justify-between gap-7 rounded-[24px] bg-brand p-[26px] text-center text-white sm:rounded-[32px] sm:p-9 sm:text-left">
        {flag(d, 'showMascot') && (
          <div className="mx-auto flex-none rounded-[22px] bg-white px-1.5 py-2.5 sm:mx-0">
            <MascotBody width={130} />
          </div>
        )}
        <div className="min-w-[240px] flex-1">
          <h2 className="mb-1.5 text-[1.85rem] font-black text-white">{txt(d, 'title')}</h2>
          {txt(d, 'text') && <p className="max-w-[52ch] text-[#e3f0ff]">{txt(d, 'text')}</p>}
        </div>
        {label &&
          (href === '/devis' ? (
            <QuoteLink className="btn w-full border-white bg-white text-navy hover:bg-sky sm:w-auto">{label}</QuoteLink>
          ) : (
            <Link href={href} className="btn w-full border-white bg-white text-navy hover:bg-sky sm:w-auto">
              {label}
            </Link>
          ))}
      </div>
    </div>
  );
}

function RichText({ d, settings }: { d: D; settings: Settings }) {
  return (
    <Wrap>
      <div className={flag(d, 'narrow') ? 'max-w-[72ch]' : ''}>
        {txt(d, 'title') && <h2 className="mb-4 text-[1.85rem] font-black">{txt(d, 'title')}</h2>}
        <Markdown settings={settings}>{txt(d, 'body')}</Markdown>
      </div>
    </Wrap>
  );
}

function ImageText({ d, settings }: { d: D; settings: Settings }) {
  const image = txt(d, 'image');
  const left = txt(d, 'imagePosition') === 'left';
  return (
    <Wrap>
      <div className="grid items-center gap-8 md:grid-cols-2">
        <div className={left ? 'md:order-2' : ''}>
          {txt(d, 'title') && <h2 className="mb-3 text-[1.85rem] font-black">{txt(d, 'title')}</h2>}
          <Markdown settings={settings}>{txt(d, 'body')}</Markdown>
          {txt(d, 'buttonLabel') && safeHref(txt(d, 'buttonHref'), '') && (
            <Link href={safeHref(txt(d, 'buttonHref'))} className="btn mt-6">
              {txt(d, 'buttonLabel')}
            </Link>
          )}
        </div>
        {image && (
          <SafeImage src={image} alt={txt(d, 'imageAlt')} width={640} height={480} className="h-auto w-full rounded-[22px] object-cover" sizes="(min-width: 768px) 50vw, 100vw" />
        )}
      </div>
    </Wrap>
  );
}

async function ProductsGrid({ d }: { d: D }) {
  const products = await getProducts();
  if (!products.length) return null;
  return (
    <Wrap>
      <SectionHeading d={d} />
      <div className="mt-7 grid gap-4 md:grid-cols-2">
        {products.map((p) => (
          <Link key={p.slug} href={`/assurance/${p.slug}`} className="group rounded-[22px] border-2 border-line p-6 transition hover:border-brand hover:shadow-soft">
            <h3 className="text-xl font-black">{p.name}</h3>
            <p className="mt-2 text-muted">{p.shortDescription}</p>
            <span className="mt-4 inline-block font-display font-extrabold text-brand-dark group-hover:underline">En savoir plus →</span>
          </Link>
        ))}
      </div>
    </Wrap>
  );
}

async function Testimonials({ d }: { d: D }) {
  const items = await getTestimonials();
  if (!items.length) return null;
  return (
    <Wrap tone="mist">
      <SectionHeading d={d} />
      <div className="mt-7 grid gap-4 md:grid-cols-3">
        {items.map((t) => (
          <figure key={t.id} className="rounded-[22px] bg-white p-6 shadow-soft">
            <blockquote className="text-ink">« {t.text} »</blockquote>
            <figcaption className="mt-3 text-sm text-muted">
              <b className="text-navy">{t.authorName}</b>
              {[t.trade, t.company].filter(Boolean).length > 0 && <>, {[t.trade, t.company].filter(Boolean).join(', ')}</>}
            </figcaption>
          </figure>
        ))}
      </div>
    </Wrap>
  );
}

async function ArticlesList({ d }: { d: D }) {
  const articles = await getArticles(Number(d.limit) || 3);
  if (!articles.length) return null;
  return (
    <Wrap>
      <SectionHeading d={d} />
      <div className="mt-7 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {articles.map((a) => (
          <Link key={a.slug} href={`/guides/${a.slug}`} className="group flex flex-col overflow-hidden rounded-[22px] border-2 border-line transition hover:border-brand">
            {a.coverImage && <SafeImage src={a.coverImage} alt="" width={480} height={270} className="aspect-video w-full object-cover" sizes="(min-width: 1024px) 33vw, 100vw" />}
            <div className="flex flex-1 flex-col p-5">
              <time dateTime={a.publishedAt} className="text-sm text-muted">
                {new Date(a.publishedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}
              </time>
              <h3 className="mt-1 text-lg font-extrabold group-hover:underline">{a.title}</h3>
              <p className="mt-2 text-muted">{a.excerpt}</p>
            </div>
          </Link>
        ))}
      </div>
    </Wrap>
  );
}

function QuoteFormBlock({ d }: { d: D }) {
  return (
    <Wrap>
      <div className="mx-auto max-w-[620px]">
        <SectionHeading d={d} />
        <div className="mt-6 rounded-[28px] bg-white p-5 shadow-card sm:p-[30px]">
          <FormBlock formKey={txt(d, 'formKey') || 'devis'} />
        </div>
      </div>
    </Wrap>
  );
}

const ToComplete = ({ label }: { label: string }) => <span className="to-complete">{label} à compléter</span>;

function ContactInfo({ d, settings }: { d: D; settings: Settings }) {
  const c = settings.contact;
  const rows = [
    c.phone && { k: 'Téléphone', v: <a className="link" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>{c.phone}</a> },
    c.email && { k: 'E-mail', v: <a className="link" href={`mailto:${c.email}`}>{c.email}</a> },
    c.address && { k: 'Adresse', v: <span className="whitespace-pre-line">{c.address}</span> },
    c.openingHours && { k: 'Horaires', v: c.openingHours },
  ].filter(Boolean) as { k: string; v: ReactNode }[];
  return (
    <Wrap>
      {txt(d, 'title') && <h2 className="text-[1.85rem] font-black">{txt(d, 'title')}</h2>}
      {rows.length ? (
        <dl className="mt-4 grid max-w-xl grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-[14px] bg-mist p-5">
          {rows.map((r) => (
            <div key={r.k} className="contents">
              <dt className="text-muted">{r.k}</dt>
              <dd className="font-semibold">{r.v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-3"><ToComplete label="Coordonnées" /></p>
      )}
    </Wrap>
  );
}

const LEGAL_SETS: Record<string, [keyof Settings['legal'], string][]> = {
  identity: [
    ['companyName', 'Dénomination sociale'],
    ['legalForm', 'Forme juridique'],
    ['capital', 'Capital social'],
    ['siren', 'SIREN'],
    ['rcs', 'Immatriculation'],
    ['vatNumber', 'TVA intracommunautaire'],
    ['address', 'Siège social'],
    ['publicationDirector', 'Directeur de la publication'],
  ],
  broker: [
    ['oriasCategory', 'Statut'],
    ['orias', 'Numéro ORIAS'],
    ['brokerAuthorityText', 'Autorité de contrôle'],
    ['professionalLiability', 'Responsabilité civile professionnelle'],
    ['financialGuarantee', 'Garantie financière'],
    ['insurersDisclosure', 'Assureurs partenaires'],
    ['capitalLinks', 'Liens capitalistiques'],
  ],
  complaints: [
    ['complaintsContact', 'Service réclamations'],
    ['complaintsDelays', 'Délais de traitement'],
    ['mediatorName', 'Médiateur'],
    ['mediatorAddress', 'Adresse du médiateur'],
    ['mediatorUrl', 'Site du médiateur'],
  ],
  host: [
    ['hostName', 'Hébergeur'],
    ['hostAddress', 'Adresse'],
    ['hostContact', 'Contact'],
  ],
};

function LegalInfo({ d, settings }: { d: D; settings: Settings }) {
  const set = LEGAL_SETS[txt(d, 'set')] ?? LEGAL_SETS.identity!;
  return (
    <Wrap>
      <div className="max-w-[72ch]">
        {txt(d, 'title') && <h2 className="mb-4 text-[1.85rem] font-black">{txt(d, 'title')}</h2>}
        <dl className="grid gap-x-6 gap-y-3 rounded-[14px] bg-mist p-5 sm:grid-cols-[minmax(0,14rem)_1fr]">
          {set.map(([key, label]) => {
            const v = settings.legal[key];
            return (
              <div key={key} className="contents">
                <dt className="text-muted">{label}</dt>
                <dd className="font-semibold break-words whitespace-pre-line">
                  {v ? key === 'mediatorUrl' ? <a className="link" href={v} rel="noopener noreferrer" target="_blank">{v}</a> : v : <ToComplete label="Information" />}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
    </Wrap>
  );
}

/* ───────── Rendu d'une liste de sections ───────── */

export function Sections({ sections, settings }: { sections: Section[]; settings: Settings }) {
  return (
    <>
      {sections
        .filter((s) => !s.hidden)
        .map((s) => {
          const d = s.data ?? {};
          switch (s.type) {
            case 'hero': return <Hero key={s.id} d={d} />;
            case 'highlights': return <Highlights key={s.id} d={d} />;
            case 'trades_grid': return <TradesGrid key={s.id} d={d} />;
            case 'features': return <Features key={s.id} d={d} />;
            case 'steps': return <Steps key={s.id} d={d} />;
            case 'checklist': return <Checklist key={s.id} d={d} />;
            case 'faq': return <Faq key={s.id} d={d} />;
            case 'cta': return <Cta key={s.id} d={d} />;
            case 'rich_text': return <RichText key={s.id} d={d} settings={settings} />;
            case 'image_text': return <ImageText key={s.id} d={d} settings={settings} />;
            case 'products_grid': return <ProductsGrid key={s.id} d={d} />;
            case 'testimonials': return <Testimonials key={s.id} d={d} />;
            case 'articles_list': return <ArticlesList key={s.id} d={d} />;
            case 'quote_form': return <QuoteFormBlock key={s.id} d={d} />;
            case 'contact_info': return <ContactInfo key={s.id} d={d} settings={settings} />;
            case 'legal_info': return <LegalInfo key={s.id} d={d} settings={settings} />;
            default: return null;
          }
        })}
    </>
  );
}
