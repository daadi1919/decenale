import Link from 'next/link';
import { breadcrumbJsonLd } from '@/lib/seo/jsonld';
import { JsonLd } from './JsonLd';

export function Breadcrumbs({ items }: { items: { name: string; path: string }[] }) {
  return (
    <>
      <nav aria-label="Fil d’Ariane" className="text-[0.9rem]">
        <ol className="flex flex-wrap items-center gap-1.5">
          {items.map((it, i) => (
            <li key={it.path} className="flex items-center gap-1.5">
              {i > 0 && <span aria-hidden="true" className="opacity-50">/</span>}
              {i === items.length - 1 ? (
                <span aria-current="page" className="font-semibold">{it.name}</span>
              ) : (
                <Link href={it.path} className="underline-offset-4 opacity-80 hover:underline hover:opacity-100">{it.name}</Link>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <JsonLd data={breadcrumbJsonLd(items)} />
    </>
  );
}
