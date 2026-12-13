import type { Settings } from '@/lib/settings/definitions';
import { siteUrl } from './site-url';

const clean = <T extends Record<string, unknown>>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null && !(Array.isArray(v) && !v.length)));

/** Organisation : seules les informations réellement renseignées sont publiées. */
export function organizationJsonLd(s: Settings) {
  return clean({
    '@context': 'https://schema.org',
    '@type': s.seo.organizationType,
    '@id': siteUrl('/#organization'),
    name: s.site.name,
    legalName: s.legal.companyName,
    url: siteUrl('/'),
    logo: s.site.logo || undefined,
    telephone: s.contact.phone,
    email: s.contact.email,
    address: s.contact.address ? { '@type': 'PostalAddress', streetAddress: s.contact.address, addressCountry: 'FR' } : undefined,
    areaServed: s.seo.areaServed,
    identifier: s.legal.orias ? { '@type': 'PropertyValue', propertyID: 'ORIAS', value: s.legal.orias } : undefined,
  });
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: siteUrl(it.path) })),
  };
}

export function faqJsonLd(items: { question: string; answer: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((q) => ({ '@type': 'Question', name: q.question, acceptedAnswer: { '@type': 'Answer', text: q.answer } })),
  };
}

export function serviceJsonLd(s: Settings, p: { name: string; description: string; path: string }) {
  return clean({
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: p.name,
    description: p.description,
    serviceType: p.name,
    url: siteUrl(p.path),
    areaServed: s.seo.areaServed,
    provider: { '@id': siteUrl('/#organization') },
  });
}

export function articleJsonLd(s: Settings, a: { title: string; description: string; path: string; publishedAt: string; updatedAt: string; image?: string | null }) {
  return clean({
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: a.title,
    description: a.description,
    datePublished: a.publishedAt,
    dateModified: a.updatedAt,
    mainEntityOfPage: siteUrl(a.path),
    image: a.image || undefined,
    publisher: { '@id': siteUrl('/#organization') },
    author: { '@type': 'Organization', name: s.site.name },
  });
}
