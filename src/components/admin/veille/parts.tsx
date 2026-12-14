'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useTransition, type ReactNode } from 'react';
import type { ActionResult } from '@/lib/admin/action-result';

export interface SubNavLink {
  href: string;
  label: string;
}

/** Sous-navigation de la veille : le lien actif est le plus long préfixe correspondant. */
export function VeilleSubNav({ links, label = 'Veille et prospection' }: { links: SubNavLink[]; label?: string }) {
  const pathname = usePathname();
  const activeHref = links
    .filter((l) => pathname === l.href || pathname.startsWith(`${l.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label={label} className="mb-6 -mx-1 overflow-x-auto">
      <ul className="flex min-w-max gap-1 px-1">
        {links.map((l) => (
          <li key={l.href}>
            <Link
              href={l.href}
              aria-current={l.href === activeHref ? 'page' : undefined}
              className="block rounded-full border border-line bg-white px-3 py-1.5 text-sm font-semibold text-navy hover:bg-mist aria-[current=page]:border-navy aria-[current=page]:bg-navy aria-[current=page]:text-white"
            >
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Bouton déclenchant une Server Action sans formulaire, avec retour affiché. */
export function RunButton({ action, children, className = 'btn-secondary btn-sm' }: { action: () => Promise<ActionResult>; children: ReactNode; className?: string }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<ActionResult | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        className={className}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setRes(await action());
          })
        }
      >
        {pending ? '…' : children}
      </button>
      {res?.message && (
        <span role={res.ok ? 'status' : 'alert'} className={`text-sm ${res.ok ? 'text-ok' : 'text-err'}`}>
          {res.message}
        </span>
      )}
    </span>
  );
}

/** Case « tout sélectionner » pour les tableaux à actions groupées. */
export function CheckAll({ name, formId }: { name: string; formId: string }) {
  return (
    <input
      type="checkbox"
      aria-label="Tout sélectionner"
      onChange={(e) => {
        const form = document.getElementById(formId) as HTMLFormElement | null;
        form?.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${name}"]`).forEach((c) => (c.checked = e.currentTarget.checked));
      }}
    />
  );
}

/** Sélecteur de colonnes d'export (CSV, XLSX, JSON), avec les filtres courants de la liste. */
export function ExportPanel({ entity, columns, query }: { entity: string; columns: { key: string; label: string; personal?: boolean }[]; query: string }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>(columns.filter((c) => !c.personal).map((c) => c.key));
  const href = (format: string) => {
    const p = new URLSearchParams(query);
    p.delete('page');
    p.set('entite', entity);
    p.set('format', format);
    p.set('cols', selected.join(','));
    return `/admin/export-veille?${p.toString()}`;
  };
  return (
    <div className="relative">
      <button type="button" className="btn-secondary btn-sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Exporter
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-80 rounded-2xl border border-line bg-white p-4 shadow-lg">
          <p className="mb-2 text-sm font-bold">Colonnes exportées</p>
          <div className="grid max-h-64 gap-1 overflow-y-auto text-sm">
            {columns.map((c) => (
              <label key={c.key} className="flex items-center gap-2">
                <input type="checkbox" checked={selected.includes(c.key)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, c.key] : s.filter((k) => k !== c.key)))} />
                {c.label}
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">Les filtres de la liste s’appliquent. Les entreprises non diffusibles sont exclues.</p>
          <div className="mt-3 flex gap-2">
            {['csv', 'xlsx', 'json'].map((f) => (
              <a key={f} className={`btn btn-sm ${selected.length ? '' : 'pointer-events-none opacity-50'}`} href={href(f)}>
                {f.toUpperCase()}
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
