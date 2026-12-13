'use client';

import { useState } from 'react';
import { BLOCKS, newSection } from '@/lib/blocks/registry';
import { BLOCK_TYPES, type BlockType, type Section } from '@/lib/blocks/types';
import { IconBtn, SchemaEditor } from './SchemaEditor';

export function SectionsEditor({ value, onChange }: { value: Section[]; onChange: (v: Section[]) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [type, setType] = useState<BlockType>('rich_text');

  const update = (id: string, patch: Partial<Section>) => onChange(value.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[i], next[j]] = [next[j]!, next[i]!];
    onChange(next);
  };

  return (
    <div className="mt-2">
      <ol className="grid gap-2">
        {value.map((s, i) => {
          const def = BLOCKS[s.type];
          const preview = typeof s.data?.title === 'string' && s.data.title ? ` · ${s.data.title}` : '';
          return (
            <li key={s.id} className={`rounded-xl border bg-white ${s.hidden ? 'border-dashed border-line opacity-70' : 'border-line'}`}>
              <div className="flex items-center gap-1 px-3 py-2">
                <button type="button" className="min-w-0 flex-1 cursor-pointer truncate text-left text-sm" onClick={() => setOpen(open === s.id ? null : s.id)} aria-expanded={open === s.id}>
                  <span className="font-bold text-navy">{open === s.id ? '▾' : '▸'} {def?.label ?? s.type}</span>
                  <span className="text-muted">{preview}</span>
                  {s.hidden && <span className="ml-2 text-xs font-bold text-muted">(masqué)</span>}
                </button>
                <IconBtn label={s.hidden ? 'Afficher' : 'Masquer'} onClick={() => update(s.id, { hidden: !s.hidden })}>{s.hidden ? '◌' : '●'}</IconBtn>
                <IconBtn label="Monter" onClick={() => move(i, -1)} disabled={i === 0}>↑</IconBtn>
                <IconBtn label="Descendre" onClick={() => move(i, 1)} disabled={i === value.length - 1}>↓</IconBtn>
                <IconBtn label="Supprimer la section" onClick={() => onChange(value.filter((x) => x.id !== s.id))}>✕</IconBtn>
              </div>
              {open === s.id && def && (
                <div className="border-t border-line bg-mist/60 p-4">
                  <p className="mb-3 text-xs text-muted">{def.description}</p>
                  <SchemaEditor fields={def.fields} value={s.data ?? {}} onChange={(data) => update(s.id, { data })} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select className="field-input min-h-10 w-auto py-2 text-sm" value={type} onChange={(e) => setType(e.target.value as BlockType)} aria-label="Type de section à ajouter">
          {BLOCK_TYPES.map((t) => (
            <option key={t} value={t}>
              {BLOCKS[t].label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="cursor-pointer rounded-full border border-dashed border-brand px-3 py-1.5 text-sm font-bold text-brand-dark hover:bg-sky"
          onClick={() => {
            const s = newSection(type);
            onChange([...value, s]);
            setOpen(s.id);
          }}
        >
          + Ajouter la section
        </button>
      </div>
    </div>
  );
}
