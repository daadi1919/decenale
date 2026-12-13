import type { ReactNode } from 'react';
import { Breadcrumbs } from '../Breadcrumbs';
import { Photo } from './Photo';
import type { StockPhoto } from './photos';

/** En-tête des pages intérieures : bandeau ardoise, fil d'Ariane, titre, actions, photo facultative. */
export function PageHeader({
  crumbs,
  kicker,
  title,
  intro,
  actions,
  image,
  fallback,
}: {
  crumbs: { name: string; path: string }[];
  kicker?: string;
  title: string;
  intro?: ReactNode;
  actions?: ReactNode;
  image?: string | null;
  fallback?: StockPhoto;
}) {
  const withPhoto = Boolean(image || fallback);
  return (
    <section className="s-hero">
      {withPhoto && fallback && (
        <div className="s-hero__photo">
          <Photo src={image} alt="" fallback={fallback} className="h-full" sizes="(min-width: 1024px) 42vw, 1px" priority />
          <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-(--s-ink) via-(--s-ink)/20 to-transparent" />
        </div>
      )}
      <div className="s-container pt-8 pb-12 lg:pt-10 lg:pb-20">
        <div className="text-[#c4cdcd]">
          <Breadcrumbs items={crumbs} />
        </div>
        <div className={withPhoto ? 'lg:max-w-[54%]' : 'max-w-[48rem]'}>
          {kicker && <p className="s-kicker mt-8 lg:mt-12">{kicker}</p>}
          <h1 className={`s-h1 ${kicker ? 'mt-2' : 'mt-8 lg:mt-12'}`}>{title}</h1>
          {intro && <div className="s-lead mt-5 max-w-[56ch]">{intro}</div>}
          {actions && <div className="mt-8 flex flex-wrap gap-3">{actions}</div>}
        </div>
      </div>
    </section>
  );
}
