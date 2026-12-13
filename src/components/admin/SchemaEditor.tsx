'use client';

import { useId, useState } from 'react';
import type { EditorField } from '@/lib/admin/editor-types';
import { MediaPicker } from './MediaPicker';
import { SectionsEditor } from './SectionsEditor';
import type { Section } from '@/lib/blocks/types';

type Obj = Record<string, unknown>;

const inputCls = 'field-input min-h-10 py-2 text-sm';
const labelCls = 'mb-1 block text-sm font-semibold text-ink';
const helpCls = 'mt-1 block text-xs text-muted';

export function SchemaEditor({ fields, value, onChange }: { fields: EditorField[]; value: Obj; onChange: (v: Obj) => void }) {
  return (
    <div className="grid gap-4">
      {fields.map((f) => (
        <FieldEditor key={f.key} field={f} value={value?.[f.key]} onChange={(v) => onChange({ ...value, [f.key]: v })} />
      ))}
    </div>
  );
}

function StringsInput({ id, value, onChange }: { id: string; value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join('\n'));
  return (
    <textarea
      id={id}
      rows={Math.min(10, Math.max(3, value.length + 1))}
      className={inputCls}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value.split('\n').map((l) => l.trim()).filter(Boolean));
      }}
    />
  );
}

const toLocalInput = (iso: unknown) => {
  if (typeof iso !== 'string' || !iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function FieldEditor({ field: f, value, onChange }: { field: EditorField; value: unknown; onChange: (v: unknown) => void }) {
  const id = useId();
  const str = typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
  const help = f.help ? <span className={helpCls}>{f.help}</span> : null;

  switch (f.kind) {
    case 'boolean':
      return (
        <div>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm font-semibold">
            <input type="checkbox" className="mt-0.5 size-4 accent-brand" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
            {f.label}
          </label>
          {help}
        </div>
      );
    case 'list':
      return <ListEditor field={f} value={Array.isArray(value) ? (value as Obj[]) : []} onChange={onChange} />;
    case 'sections':
      return (
        <div>
          <span className={labelCls}>{f.label}</span>
          {help}
          <SectionsEditor value={Array.isArray(value) ? (value as Section[]) : []} onChange={onChange} />
        </div>
      );
    default:
      break;
  }

  let control: React.ReactNode;
  switch (f.kind) {
    case 'textarea':
    case 'markdown':
      control = (
        <textarea
          id={id}
          rows={f.rows ?? (f.kind === 'markdown' ? 10 : 3)}
          className={`${inputCls} ${f.kind === 'markdown' ? 'font-mono text-[0.82rem] leading-relaxed' : ''}`}
          value={str}
          onChange={(e) => onChange(e.target.value)}
        />
      );
      break;
    case 'number':
      control = (
        <input
          id={id}
          type="number"
          min={f.min}
          max={f.max}
          className={`${inputCls} max-w-40`}
          value={str}
          onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
        />
      );
      break;
    case 'select':
      control = (
        <select id={id} className={inputCls} value={str} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          {f.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
      break;
    case 'strings':
      control = <StringsInput id={id} value={Array.isArray(value) ? (value as string[]) : []} onChange={onChange} />;
      break;
    case 'datetime':
      control = (
        <input
          id={id}
          type="datetime-local"
          className={`${inputCls} max-w-64`}
          value={toLocalInput(value)}
          onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : '')}
        />
      );
      break;
    case 'image':
      control = (
        <div className="flex flex-wrap items-center gap-2">
          {str && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={str} alt="" className="size-12 rounded-lg border border-line object-cover" />
          )}
          <input id={id} type="url" placeholder="https://…" className={`${inputCls} min-w-0 flex-1`} value={str} onChange={(e) => onChange(e.target.value)} />
          <MediaPicker onSelect={onChange} />
          {str && (
            <button type="button" className="text-sm text-muted underline" onClick={() => onChange('')}>
              Retirer
            </button>
          )}
        </div>
      );
      break;
    default:
      control = (
        <input
          id={id}
          type={f.kind === 'url' ? 'text' : 'text'}
          placeholder={'placeholder' in f ? f.placeholder : undefined}
          className={inputCls}
          value={str}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
  return (
    <div>
      <label htmlFor={id} className={labelCls}>
        {f.label}
      </label>
      {control}
      {help}
    </div>
  );
}

function ListEditor({ field, value, onChange }: { field: Extract<EditorField, { kind: 'list' }>; value: Obj[]; onChange: (v: Obj[]) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[i], next[j]] = [next[j]!, next[i]!];
    onChange(next);
    setOpen(j);
  };
  return (
    <div>
      <span className={labelCls}>{field.label}</span>
      {field.help && <span className={`${helpCls} mb-2`}>{field.help}</span>}
      <ol className="grid gap-2">
        {value.map((item, i) => {
          const title = (field.titleKey && typeof item[field.titleKey] === 'string' && (item[field.titleKey] as string)) || `${field.itemLabel} ${i + 1}`;
          return (
            <li key={i} className="rounded-xl border border-line bg-white">
              <div className="flex items-center gap-1 px-3 py-2">
                <button type="button" className="min-w-0 flex-1 cursor-pointer truncate text-left text-sm font-bold text-navy" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
                  {open === i ? '▾' : '▸'} {title}
                </button>
                <IconBtn label="Monter" onClick={() => move(i, -1)} disabled={i === 0}>↑</IconBtn>
                <IconBtn label="Descendre" onClick={() => move(i, 1)} disabled={i === value.length - 1}>↓</IconBtn>
                <IconBtn label="Supprimer" onClick={() => onChange(value.filter((_, k) => k !== i))}>✕</IconBtn>
              </div>
              {open === i && (
                <div className="border-t border-line bg-mist/60 p-3">
                  <SchemaEditor fields={field.fields} value={item} onChange={(v) => onChange(value.map((x, k) => (k === i ? v : x)))} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        className="mt-2 cursor-pointer rounded-full border border-dashed border-brand px-3 py-1.5 text-sm font-bold text-brand-dark hover:bg-sky"
        onClick={() => {
          onChange([...value, {}]);
          setOpen(value.length);
        }}
      >
        + Ajouter {field.itemLabel.toLowerCase()}
      </button>
    </div>
  );
}

export function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} disabled={disabled} onClick={onClick} className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted hover:bg-mist hover:text-navy disabled:cursor-default disabled:opacity-30">
      {children}
    </button>
  );
}

/** Éditeur autonome qui sérialise sa valeur dans un champ caché (pour les Server Actions). */
export function JsonField({ name, fields, initial }: { name: string; fields: EditorField[]; initial: Obj }) {
  const [value, setValue] = useState<Obj>(initial);
  return (
    <>
      <SchemaEditor fields={fields} value={value} onChange={setValue} />
      <input type="hidden" name={name} value={JSON.stringify(value)} />
    </>
  );
}
