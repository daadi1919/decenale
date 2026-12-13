import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import Link from 'next/link';
import { interpolate } from '@/lib/content/interpolate';
import type { Settings } from '@/lib/settings/definitions';

/**
 * Rendu Markdown sûr : le HTML brut n'est pas interprété (comportement par défaut de react-markdown).
 * Les variables {{groupe.cle}} sont remplacées par les paramètres.
 */
export function Markdown({
  children,
  settings,
  className = 'prose prose-slate max-w-none prose-headings:font-display prose-headings:text-navy prose-a:text-brand-dark',
}: {
  children: string;
  settings?: Settings;
  className?: string;
}) {
  const text = settings ? interpolate(children, settings as unknown as Record<string, Record<string, unknown>>) : children;
  return (
    <div className={className}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href = '', children }) => {
            if (href === '#cookies') {
              return (
                <a href="#cookies" data-open-consent="">
                  {children}
                </a>
              );
            }
            return href.startsWith('/') ? (
              <Link href={href}>{children}</Link>
            ) : (
              <a href={href} rel="noopener noreferrer" target="_blank">
                {children}
              </a>
            );
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

/** Rend « **texte** » en surlignage de couleur, sans autre Markdown (titres, accroches). */
export function Emphasis({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <strong key={i} className="font-bold text-brand">
            {p}
          </strong>
        ) : (
          p
        ),
      )}
    </>
  );
}
