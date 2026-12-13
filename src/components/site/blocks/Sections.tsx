import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Section } from '@/lib/blocks/types';
import type { Settings } from '@/lib/settings/definitions';
import { getArticles, getFaq, getProducts, getTestimonials, getTradeCatalog } from '@/lib/content/queries';
import { faqJsonLd } from '@/lib/seo/jsonld';
import { Emphasis, Markdown } from '@/components/site/Markdown';
import { Photo } from '@/components/site/ui/Photo';
import { PHOTOS, productPhoto } from '@/components/site/ui/photos';
import { JsonLd } from '@/components/site/JsonLd';
import { SafeImage } from '@/components/site/SafeImage';
import { QuoteLink } from '@/components/forms/QuoteLink';
import { FormBlock } from './FormBlock';
import { safeHref } from '@/lib/security/safe-href';

type D = Record<string, unknown>;
const txt = (d: D, k: string) => (typeof d[k] === 'string' ? (d[k] as string) : '');
const list = <T,>(d: D, k: string) => (Array.isArray(d[k]) ? (d[k] as T[]) : []);
const flag = (d: D, k: string) => d[k] === true;

/*
 * Rendu public des blocs administrables.
 * Les champs « mascotte » (showMascot, bubbleTitle, bubbleText) restent enregistrés
 * par l'administration mais ne sont plus affichés par cette identité graphique.
 */

function SectionHeading({ d, tone = 'light' }: { d: D; tone?: 'light' | 'dark' }) {
  const title = txt(d, 'title');
  const intro = txt(d, 'intro');
  if (!title && !intro) return null;
  return (
    <div className="max-w-[46rem]">
      {title && <h2 className="s-h2">{title}</h2>}
      {intro && <p className={`s-lead mt-4 ${tone === 'dark' ? '' : 's-muted'}`}>{intro}</p>}
    </div>
  );
}

function Wrap({ children, tone = 'white', id }: { children: ReactNode; tone?: 'white' | 'stone' | 'dark'; id?: string }) {
  const cls = tone === 'stone' ? 's-section s-section--stone' : tone === 'dark' ? 's-section s-section--dark' : 's-section';
  return (
    <section id={id} className={cls}>
      <div className="s-container">{children}</div>
    </section>
  );
}

function CtaButtons({ d, tone = 'light' }: { d: D; tone?: 'light' | 'dark' }) {
  const p = { label: txt(d, 'primaryLabel'), href: safeHref(txt(d, 'primaryHref'), '') };
  const s = { label: txt(d, 'secondaryLabel'), href: safeHref(txt(d, 'secondaryHref'), '') };
  if (!p.label && !s.label) return null;
  const second = tone === 'dark' ? 's-btn s-btn--light' : 's-btn s-btn--ghost';
  return (
    <div className="mt-8 flex flex-wrap gap-3">
      {p.label && p.href && (p.href === '/devis' ? <QuoteLink className="s-btn s-btn--primary">{p.label}</QuoteLink> : <Link href={p.href} className="s-btn s-btn--primary">{p.label}</Link>)}
      {s.label && s.href && <Link href={s.href} className={second}>{s.label}</Link>}
    </div>
  );
}

/* ───────── Bandeau principal ───────── */

async function Hero({ d }: { d: D }) {
  const withForm = flag(d, 'showQuoteForm');
  const bullets = list<string>(d, 'bullets').filter(Boolean);
  const image = txt(d, 'image');

  const titleBlock = (
    <div className="max-w-[40rem]">
      {txt(d, 'eyebrow') && <p className="s-kicker mb-4">{txt(d, 'eyebrow')}</p>}
      <h1 className="s-display">{txt(d, 'title')}</h1>
      {txt(d, 'subtitle') && (
        <p className="s-lead mt-6 max-w-[36ch]">
          <Emphasis text={txt(d, 'subtitle')} />
        </p>
      )}
      {bullets.length > 0 && (
        <ul className="mt-8 grid gap-3 text-[1.05rem] font-semibold text-white">
          {bullets.map((b) => (
            <li key={b} className="s-check">{b}</li>
          ))}
        </ul>
      )}
      {!withForm && <CtaButtons d={d} tone="dark" />}
    </div>
  );

  const photo = (
    <Photo
      src={image}
      alt={txt(d, 'imageAlt')}
      fallback={PHOTOS.chantierMaison}
      className="h-full"
      imgClassName="h-full w-full object-cover"
      sizes="(min-width: 1024px) 42vw, 1px"
      priority
    />
  );

  if (withForm) {
    return (
      <section className="s-hero">
        <div className="s-hero__photo" aria-hidden={image ? undefined : true}>
          {photo}
          <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-(--s-ink) via-(--s-ink)/30 to-transparent" />
        </div>
        <div className="s-container grid gap-10 pt-12 pb-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,500px)] lg:gap-16 lg:pt-20 lg:pb-24">
          <div className="lg:pt-6">{titleBlock}</div>
          <div className="s-panel p-5 sm:p-8">
            <FormBlock formKey={txt(d, 'formKey') || 'devis'} />
          </div>
        </div>
      </section>
    );
  }
  return (
    <section className="s-hero">
      <div className="s-hero__photo">
        {photo}
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-(--s-ink) via-(--s-ink)/20 to-transparent" />
      </div>
      <div className="s-container py-14 lg:min-h-[480px] lg:py-24">
        <div className="lg:max-w-[52%]">{titleBlock}</div>
      </div>
    </section>
  );
}

/* ───────── Repères (sous le bandeau) ───────── */

function Highlights({ d }: { d: D }) {
  const items = list<{ title: string; text: string }>(d, 'items');
  if (!items.length) return null;
  return (
    <section className="border-b border-(--s-line) bg-(--s-stone-2)">
      <ul className="s-container grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((it) => (
          <li
            key={it.title}
            className="border-t border-(--s-line) py-6 first:border-t-0 sm:border-t-0 sm:py-8 sm:pr-6 sm:nth-[n+3]:border-t lg:nth-[n+3]:border-t-0 lg:border-l lg:pl-6 lg:first:border-l-0 lg:first:pl-0"
          >
            <b className="block text-[1.15rem] leading-tight font-extrabold text-(--s-ink)">{it.title}</b>
            <span className="mt-1 block text-[0.95rem] text-(--s-muted)">{it.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ───────── Métiers ───────── */

async function TradesGrid({ d }: { d: D }) {
  const { categories, trades } = await getTradeCatalog();
  const shown = flag(d, 'onlyHome') ? trades.filter((t) => t.showOnHome) : trades;
  const toQuote = txt(d, 'linkTo') === 'quote';
  const tile =
    'group flex min-h-16 items-center justify-between gap-2 bg-white px-3 py-3 leading-snug font-semibold sm:px-4 text-(--s-ink) transition-colors hover:bg-(--s-ink) hover:text-white';
  const chevron = (
    <svg viewBox="0 0 24 24" className="size-4 flex-none text-(--s-line-strong) group-hover:text-(--s-signal)" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
      <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  const item = (t: { slug: string; name: string }) =>
    toQuote ? (
      <QuoteLink trade={t.name} className={tile}>
        {t.name}
        {chevron}
      </QuoteLink>
    ) : (
      <Link href={`/metiers/${t.slug}`} className={tile}>
        {t.name}
        {chevron}
      </Link>
    );
  const other = flag(d, 'showOther') ? (
    <li className="flex *:flex-1">
      <QuoteLink className={`${tile} text-(--s-muted)`}>
        Autre métier
        {chevron}
      </QuoteLink>
    </li>
  ) : null;
  // Grille à filets de 1 px : chaque case porte ses bordures droite et basse.
  const grid = 'grid grid-cols-2 border-t border-l border-(--s-line) md:grid-cols-3 lg:grid-cols-4 [&>li]:border-r [&>li]:border-b [&>li]:border-(--s-line)';

  const grouped = !flag(d, 'onlyHome') && categories.length > 0;
  return (
    <Wrap>
      <SectionHeading d={d} />
      {grouped ? (
        <div className="mt-10 grid gap-10">
          {categories.map((c) => {
            const inCat = shown.filter((t) => t.categoryId === c.id);
            if (!inCat.length) return null;
            return (
              <div key={c.id}>
                <h3 className="s-h3">{c.name}</h3>
                {c.description && <p className="mt-1 max-w-[62ch] text-(--s-muted)">{c.description}</p>}
                <ul className={`mt-4 ${grid}`}>{inCat.map((t) => <li key={t.slug} className="flex *:flex-1">{item(t)}</li>)}</ul>
              </div>
            );
          })}
          {shown.some((t) => !t.categoryId) && (
            <ul className={grid}>{shown.filter((t) => !t.categoryId).map((t) => <li key={t.slug} className="flex *:flex-1">{item(t)}</li>)}</ul>
          )}
        </div>
      ) : (
        <ul className={`mt-10 ${grid}`}>
          {shown.map((t) => (
            <li key={t.slug} className="flex *:flex-1">{item(t)}</li>
          ))}
          {other}
        </ul>
      )}
    </Wrap>
  );
}

/* ───────── Arguments ───────── */

function Features({ d }: { d: D }) {
  const items = list<{ title: string; text: string }>(d, 'items');
  return (
    <Wrap tone="stone">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <SectionHeading d={d} />
        <dl className="grid gap-x-10 sm:grid-cols-2">
          {items.map((it) => (
            <div key={it.title} className="border-t-2 border-(--s-ink) pt-4 pb-8">
              <dt className="s-h3">{it.title}</dt>
              <dd className="mt-2 text-(--s-ink-2)">{it.text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Wrap>
  );
}

/* ───────── Étapes (vraie séquence : numérotation justifiée) ───────── */

function Steps({ d }: { d: D }) {
  const items = list<{ title: string; text: string }>(d, 'items');
  return (
    <Wrap>
      <SectionHeading d={d} />
      <ol className="relative mt-12 grid gap-8 md:grid-cols-3 md:gap-10">
        {items.map((it, i) => (
          <li key={it.title} className="relative pl-16 md:pt-16 md:pl-0">
            <span
              aria-hidden="true"
              className="absolute top-0 left-0 grid size-12 place-items-center rounded-full border-2 border-(--s-ink) bg-white text-[1.15rem] font-extrabold text-(--s-ink) tabular-nums"
            >
              {i + 1}
            </span>
            {i < items.length - 1 && (
              <span aria-hidden="true" className="absolute top-12 bottom-[-2rem] left-6 w-0.5 bg-(--s-line) md:top-6 md:right-[-2.5rem] md:bottom-auto md:left-14 md:h-0.5 md:w-auto" />
            )}
            <h3 className="s-h3">{it.title}</h3>
            <p className="mt-2 text-(--s-ink-2)">{it.text}</p>
          </li>
        ))}
      </ol>
    </Wrap>
  );
}

/* ───────── Pièces à préparer ───────── */

function Checklist({ d }: { d: D }) {
  const items = list<string>(d, 'items').filter(Boolean);
  return (
    <div className="s-container pb-14 md:pb-20">
      <div className="grid gap-6 rounded-[var(--s-radius-lg)] border border-(--s-line) bg-(--s-stone-2) p-6 sm:p-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-12 lg:p-10">
        <div>
          {txt(d, 'title') && <h2 className="text-[1.45rem] leading-tight font-extrabold">{txt(d, 'title')}</h2>}
          {txt(d, 'note') && <p className="mt-3 text-[0.95rem] text-(--s-muted)">{txt(d, 'note')}</p>}
        </div>
        <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {items.map((it) => (
            <li key={it} className="s-check s-check--ink font-medium text-(--s-ink)">{it}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ───────── Questions fréquentes ───────── */

async function Faq({ d }: { d: D }) {
  const all = await getFaq(txt(d, 'group') || undefined);
  const limit = Number(d.limit) || 0;
  const items = limit > 0 ? all.slice(0, limit) : all;
  if (!items.length) return null;
  return (
    <Wrap tone="stone">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16">
        <SectionHeading d={d} />
        <div className="s-faq">
          {items.map((q) => (
            <details key={q.id}>
              <summary>{q.question}</summary>
              <p>{q.answer}</p>
            </details>
          ))}
        </div>
      </div>
      <JsonLd data={faqJsonLd(items)} />
    </Wrap>
  );
}

/* ───────── Appel à l'action ───────── */

function Cta({ d }: { d: D }) {
  const href = safeHref(txt(d, 'buttonHref'), '/devis');
  const label = txt(d, 'buttonLabel');
  return (
    <section className="s-section s-section--dark">
      <div className="s-container grid items-end gap-8 md:grid-cols-[minmax(0,1fr)_auto] md:gap-16">
        <div>
          <h2 className="s-h2">{txt(d, 'title')}</h2>
          {txt(d, 'text') && <p className="s-lead mt-4 max-w-[52ch]">{txt(d, 'text')}</p>}
        </div>
        {label &&
          (href === '/devis' ? (
            <QuoteLink className="s-btn s-btn--primary w-full px-8 md:w-auto">{label}</QuoteLink>
          ) : (
            <Link href={href} className="s-btn s-btn--primary w-full px-8 md:w-auto">
              {label}
            </Link>
          ))}
      </div>
    </section>
  );
}

/* ───────── Contenus éditoriaux ───────── */

function RichText({ d, settings }: { d: D; settings: Settings }) {
  return (
    <Wrap>
      <div className={flag(d, 'narrow') ? 'max-w-[70ch]' : ''}>
        {txt(d, 'title') && <h2 className="s-h2 mb-6">{txt(d, 'title')}</h2>}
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
      <div className="grid items-center gap-10 md:grid-cols-2 md:gap-16">
        <div className={left ? 'md:order-2' : ''}>
          {txt(d, 'title') && <h2 className="s-h2 mb-5">{txt(d, 'title')}</h2>}
          <Markdown settings={settings}>{txt(d, 'body')}</Markdown>
          {txt(d, 'buttonLabel') && safeHref(txt(d, 'buttonHref'), '') && (
            <Link href={safeHref(txt(d, 'buttonHref'))} className="s-btn s-btn--primary mt-8">
              {txt(d, 'buttonLabel')}
            </Link>
          )}
        </div>
        {image && (
          <SafeImage src={image} alt={txt(d, 'imageAlt')} width={640} height={480} className="h-auto w-full rounded-[var(--s-radius-lg)] object-cover" sizes="(min-width: 768px) 50vw, 100vw" />
        )}
      </div>
    </Wrap>
  );
}

/* ───────── Offres ───────── */

async function ProductsGrid({ d }: { d: D }) {
  const products = await getProducts();
  if (!products.length) return null;
  return (
    <Wrap>
      <SectionHeading d={d} />
      <div className="mt-10 grid gap-6 md:grid-cols-2">
        {products.map((p) => (
          <Link
            key={p.slug}
            href={`/assurance/${p.slug}`}
            className="group flex flex-col overflow-hidden rounded-[var(--s-radius-lg)] border border-(--s-line) bg-white transition-colors hover:border-(--s-ink)"
          >
            <Photo src={p.image} alt="" fallback={productPhoto(p.slug)} creditLink={false} className="aspect-[16/9]" sizes="(min-width: 768px) 50vw, 100vw" />
            <div className="flex flex-1 flex-col p-6 sm:p-8">
              <h3 className="text-[1.5rem] leading-tight font-extrabold">{p.name}</h3>
              <p className="mt-3 flex-1 text-(--s-ink-2)">{p.shortDescription}</p>
              <span className="mt-6 inline-flex items-center gap-2 font-bold text-(--s-ink) underline decoration-(--s-signal) decoration-2 underline-offset-4 group-hover:decoration-(--s-ink)">
                Voir les garanties
              </span>
            </div>
          </Link>
        ))}
      </div>
    </Wrap>
  );
}

/* ───────── Témoignages (masqués s'il n'y en a aucun en base) ───────── */

async function Testimonials({ d }: { d: D }) {
  const items = await getTestimonials();
  if (!items.length) return null;
  return (
    <Wrap>
      <SectionHeading d={d} />
      <div className="mt-10 grid gap-x-10 gap-y-8 md:grid-cols-3">
        {items.map((t) => (
          <figure key={t.id} className="border-l-2 border-(--s-signal) pl-5">
            <blockquote className="text-[1.05rem] text-(--s-ink)">« {t.text} »</blockquote>
            <figcaption className="mt-3 text-[0.9rem] text-(--s-muted)">
              <b className="text-(--s-ink)">{t.authorName}</b>
              {[t.trade, t.company].filter(Boolean).length > 0 && <>, {[t.trade, t.company].filter(Boolean).join(', ')}</>}
            </figcaption>
          </figure>
        ))}
      </div>
    </Wrap>
  );
}

/* ───────── Guides ───────── */

async function ArticlesList({ d }: { d: D }) {
  const articles = await getArticles(Number(d.limit) || 3);
  if (!articles.length) return null;
  return (
    <Wrap>
      <SectionHeading d={d} />
      <div className="mt-10 grid gap-x-8 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
        {articles.map((a) => (
          <Link key={a.slug} href={`/guides/${a.slug}`} className="group flex flex-col border-t-2 border-(--s-ink) pt-5">
            {a.coverImage && (
              <SafeImage src={a.coverImage} alt="" width={480} height={270} className="mb-5 aspect-video w-full rounded-[var(--s-radius)] object-cover" sizes="(min-width: 1024px) 33vw, 100vw" />
            )}
            <time dateTime={a.publishedAt} className="text-[0.9rem] text-(--s-muted)">
              {new Date(a.publishedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}
            </time>
            <h3 className="mt-1 text-[1.25rem] leading-snug font-bold underline-offset-4 group-hover:underline">{a.title}</h3>
            <p className="mt-2 text-(--s-ink-2)">{a.excerpt}</p>
          </Link>
        ))}
      </div>
    </Wrap>
  );
}

/* ───────── Formulaire ───────── */

function QuoteFormBlock({ d }: { d: D }) {
  return (
    <section className="s-section s-section--stone">
      <div className="s-container">
        <div className="mx-auto max-w-[640px]">
          <SectionHeading d={d} />
          <div className="s-panel mt-8 p-5 sm:p-9">
            <FormBlock formKey={txt(d, 'formKey') || 'devis'} />
          </div>
        </div>
      </div>
    </section>
  );
}

const ToComplete = ({ label }: { label: string }) => <span className="s-to-complete">{label} à compléter</span>;

function ContactInfo({ d, settings }: { d: D; settings: Settings }) {
  const c = settings.contact;
  const rows = [
    c.phone && { k: 'Téléphone', v: <a className="s-link tabular-nums" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>{c.phone}</a> },
    c.email && { k: 'E-mail', v: <a className="s-link" href={`mailto:${c.email}`}>{c.email}</a> },
    c.address && { k: 'Adresse', v: <span className="whitespace-pre-line">{c.address}</span> },
    c.openingHours && { k: 'Horaires', v: c.openingHours },
  ].filter(Boolean) as { k: string; v: ReactNode }[];
  return (
    <Wrap>
      {txt(d, 'title') && <h2 className="s-h2">{txt(d, 'title')}</h2>}
      {rows.length ? (
        <dl className="mt-6 grid max-w-2xl border-t border-(--s-line) sm:grid-cols-[12rem_1fr]">
          {rows.map((r) => (
            <div key={r.k} className="contents">
              <dt className="border-b border-(--s-line) pt-4 text-(--s-muted) sm:py-4">{r.k}</dt>
              <dd className="border-b border-(--s-line) pb-4 font-semibold text-(--s-ink) sm:py-4">{r.v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-4"><ToComplete label="Coordonnées" /></p>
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
        {txt(d, 'title') && <h2 className="s-h2 mb-6">{txt(d, 'title')}</h2>}
        <dl className="grid border-t border-(--s-line) sm:grid-cols-[minmax(0,15rem)_1fr]">
          {set.map(([key, label]) => {
            const v = settings.legal[key];
            return (
              <div key={key} className="contents">
                <dt className="pt-4 text-[0.95rem] text-(--s-muted) sm:border-b sm:border-(--s-line) sm:py-4">{label}</dt>
                <dd className="border-b border-(--s-line) pb-4 font-semibold break-words whitespace-pre-line text-(--s-ink) sm:py-4">
                  {v ? key === 'mediatorUrl' ? <a className="s-link" href={v} rel="noopener noreferrer" target="_blank">{v}</a> : v : <ToComplete label="Information" />}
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
