/** N'autorise que des liens sûrs (chemins internes, http(s), mailto, tel, ancres). */
export function safeHref(href: unknown, fallback = '#'): string {
  if (typeof href !== 'string') return fallback;
  const h = href.trim();
  if (!h) return fallback;
  if (h.startsWith('/') && !h.startsWith('//')) return h;
  if (h.startsWith('#')) return h;
  if (/^(https?:|mailto:|tel:)/i.test(h)) return h;
  return fallback;
}

export function isSafeHref(href: string) {
  return href === '' || safeHref(href, '') !== '';
}
