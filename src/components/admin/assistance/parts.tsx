'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import type { ActionResult } from '@/lib/admin/action-result';
import { ActionForm } from '@/components/admin/ActionForm';

/** Rafraîchit la page serveur à intervalle régulier, uniquement quand l'onglet est visible. */
export function AutoRefresh({ seconds = 5 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      // Pas de rafraîchissement pendant la saisie (le texte en cours n'est jamais perdu).
      const el = document.activeElement;
      if (el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') && (el as HTMLInputElement).value) return;
      router.refresh();
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}

/** Zone de réponse avec insertion des réponses types. */
export function ReplyComposer({ action, canned, disabled }: { action: (p: ActionResult, fd: FormData) => Promise<ActionResult>; canned: { title: string; body: string }[]; disabled?: boolean }) {
  const [body, setBody] = useState('');
  return (
    <ActionForm action={action} submitLabel="Envoyer au client" inlineSubmit resetOnSuccess className="grid gap-2">
      {canned.length > 0 && (
        <select className="field-input min-h-0 py-1.5 text-sm" value="" onChange={(e) => e.target.value && setBody((b) => (b ? `${b}\n\n` : '') + canned[Number(e.target.value)]!.body)} aria-label="Insérer une réponse type">
          <option value="">Insérer une réponse type…</option>
          {canned.map((c, i) => (
            <option key={c.title} value={i}>
              {c.title}
            </option>
          ))}
        </select>
      )}
      <textarea name="body" rows={4} required maxLength={8000} disabled={disabled} value={body} onChange={(e) => setBody(e.target.value)} className="field-input" placeholder="Votre réponse, visible par le client dans la conversation" />
    </ActionForm>
  );
}

/** E-mail au client : modèles, variables et aperçu avant envoi. */
export function EmailComposer({ action, templates, vars }: { action: (p: ActionResult, fd: FormData) => Promise<ActionResult>; templates: { key: string; label: string; subject: string; body: string }[]; vars: Record<string, string> }) {
  const [tpl, setTpl] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const render = (t: string) => t.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, k: string) => vars[k] ?? m);
  return (
    <ActionForm action={action} submitLabel="Envoyer l’e-mail" inlineSubmit className="grid gap-2">
      <input type="hidden" name="template" value={tpl} />
      {templates.length > 0 && (
        <select
          className="field-input min-h-0 py-1.5 text-sm"
          value={tpl}
          onChange={(e) => {
            const t = templates.find((x) => x.key === e.target.value);
            setTpl(e.target.value);
            if (t) {
              setSubject(t.subject);
              setBody(t.body);
            }
          }}
          aria-label="Modèle"
        >
          <option value="">Sans modèle</option>
          {templates.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
      )}
      <input name="subject" required maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} className="field-input min-h-0 py-2 text-sm" placeholder="Objet" />
      <textarea name="body" required rows={5} maxLength={8000} value={body} onChange={(e) => setBody(e.target.value)} className="field-input text-sm" placeholder="Message" />
      <p className="text-xs text-muted">Variables : {Object.keys(vars).map((k) => `{{${k}}}`).join(' · ')}</p>
      {(subject || body) && (
        <details className="rounded-xl border border-line bg-mist p-3 text-sm">
          <summary className="cursor-pointer font-semibold">Aperçu</summary>
          <p className="mt-2 font-semibold">{render(subject)}</p>
          <p className="mt-1 whitespace-pre-line">{render(body)}</p>
        </details>
      )}
    </ActionForm>
  );
}

/* ───────────── Formulaire générique d'une section des paramètres ───────────── */

export type Field =
  | { key: string; label: string; type: 'text' | 'textarea' | 'number'; help?: string; min?: number; max?: number }
  | { key: string; label: string; type: 'checkbox'; help?: string }
  | { key: string; label: string; type: 'select'; options: { value: string; label: string }[]; help?: string }
  | { key: string; label: string; type: 'lines' | 'emails'; help?: string }
  | { key: string; label: string; type: 'multicheck'; options: { value: string; label: string }[]; help?: string }
  | { key: string; label: string; type: 'week'; help?: string }
  | { key: string; label: string; type: 'rules'; options: { value: string; label: string }[]; help?: string }
  | { key: string; label: string; type: 'perms'; roles: { value: string; label: string }[]; options: { value: string; label: string }[]; help?: string }
  | { key: string; label: string; type: 'canned'; help?: string };

const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

/** `unwrap` : la section est une valeur simple (liste, texte) portée par ce champ. */
export function SettingsSectionForm({ action, initial, fields, unwrap }: { action: (p: ActionResult, fd: FormData) => Promise<ActionResult>; initial: Record<string, unknown>; fields: Field[]; unwrap?: string }) {
  const [v, setV] = useState<Record<string, unknown>>(initial);
  const set = (k: string, x: unknown) => setV((o) => ({ ...o, [k]: x }));
  const json = useMemo(() => JSON.stringify(unwrap ? v[unwrap] : v), [v, unwrap]);
  return (
    <ActionForm action={action} className="grid gap-4">
      <input type="hidden" name="value" value={json} />
      {fields.map((f) => (
        <div key={f.key} className="grid gap-1">
          {f.type === 'checkbox' ? (
            <label className="flex items-start gap-2 text-sm font-semibold">
              <input type="checkbox" checked={Boolean(v[f.key])} onChange={(e) => set(f.key, e.target.checked)} className="mt-1" />
              <span>{f.label}</span>
            </label>
          ) : (
            <span className="text-sm font-semibold">{f.label}</span>
          )}
          {(f.type === 'text' || f.type === 'number') && (
            <input type={f.type} min={'min' in f ? f.min : undefined} max={'max' in f ? f.max : undefined} className="field-input min-h-0 py-2 text-sm" value={String(v[f.key] ?? '')} onChange={(e) => set(f.key, f.type === 'number' ? Number(e.target.value) : e.target.value)} />
          )}
          {f.type === 'textarea' && <textarea rows={3} className="field-input text-sm" value={String(v[f.key] ?? '')} onChange={(e) => set(f.key, e.target.value)} />}
          {f.type === 'select' && (
            <select className="field-input min-h-0 py-2 text-sm" value={String(v[f.key] ?? '')} onChange={(e) => set(f.key, e.target.value)}>
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          )}
          {(f.type === 'lines' || f.type === 'emails') && (
            <textarea
              rows={4}
              className="field-input text-sm"
              value={((v[f.key] as string[] | undefined) ?? []).join('\n')}
              onChange={(e) =>
                set(
                  f.key,
                  e.target.value
                    .split('\n')
                    .map((s) => (f.type === 'emails' ? s.trim() : s))
                    .filter((s, i, a) => s.trim() || i === a.length - 1),
                )
              }
              placeholder="Une valeur par ligne"
            />
          )}
          {f.type === 'multicheck' && (
            <div className="grid gap-1 sm:grid-cols-2">
              {f.options.map((o) => {
                const arr = (v[f.key] as string[] | undefined) ?? [];
                return (
                  <label key={o.value} className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1" checked={arr.includes(o.value)} onChange={(e) => set(f.key, e.target.checked ? [...arr, o.value] : arr.filter((x) => x !== o.value))} />
                    {o.label}
                  </label>
                );
              })}
            </div>
          )}
          {f.type === 'week' && (
            <div className="grid gap-1.5">
              {((v[f.key] as { open: boolean; from: string; to: string }[] | undefined) ?? []).map((d, i, arr) => (
                <div key={DAYS[i]} className="flex flex-wrap items-center gap-2 text-sm">
                  <label className="flex w-32 items-center gap-2">
                    <input type="checkbox" checked={d.open} onChange={(e) => set(f.key, arr.map((x, j) => (j === i ? { ...x, open: e.target.checked } : x)))} />
                    {DAYS[i]}
                  </label>
                  <input type="time" className="rounded-lg border border-line px-2 py-1" value={d.from} disabled={!d.open} onChange={(e) => set(f.key, arr.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} aria-label={`${DAYS[i]} : ouverture`} />
                  <span>–</span>
                  <input type="time" className="rounded-lg border border-line px-2 py-1" value={d.to} disabled={!d.open} onChange={(e) => set(f.key, arr.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} aria-label={`${DAYS[i]} : fermeture`} />
                </div>
              ))}
            </div>
          )}
          {f.type === 'rules' && <RulesField value={(v[f.key] as { category: string; userIds: string[] }[]) ?? []} users={f.options} onChange={(x) => set(f.key, x)} />}
          {f.type === 'perms' && (
            <div className="overflow-x-auto">
              <table className="text-sm">
                <thead>
                  <tr>
                    <th className="px-2 py-1 text-left">Droit</th>
                    {f.roles.map((r) => (
                      <th key={r.value} className="px-2 py-1">
                        {r.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {f.options.map((p) => (
                    <tr key={p.value} className="border-t border-line">
                      <td className="px-2 py-1">{p.label}</td>
                      {f.roles.map((r) => {
                        const all = (v as Record<string, string[]>)[r.value] ?? [];
                        return (
                          <td key={r.value} className="px-2 py-1 text-center">
                            <input type="checkbox" aria-label={`${r.label} : ${p.label}`} checked={all.includes(p.value)} onChange={(e) => set(r.value, e.target.checked ? [...all, p.value] : all.filter((x) => x !== p.value))} />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {f.type === 'canned' && <CannedField value={(v[f.key] as { title: string; body: string }[]) ?? []} onChange={(x) => set(f.key, x)} />}
          {f.help && <span className="text-xs text-muted">{f.help}</span>}
        </div>
      ))}
    </ActionForm>
  );
}

function RulesField({ value, users, onChange }: { value: { category: string; userIds: string[] }[]; users: { value: string; label: string }[]; onChange: (v: { category: string; userIds: string[] }[]) => void }) {
  return (
    <div className="grid gap-2">
      {value.map((r, i) => (
        <div key={i} className="grid gap-1 rounded-xl border border-line p-2 text-sm">
          <div className="flex gap-2">
            <input className="flex-1 rounded-lg border border-line px-2 py-1" placeholder="Catégorie d’intention (ex. Sinistres)" value={r.category} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, category: e.target.value } : x)))} />
            <button type="button" className="text-xs text-err underline" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              Retirer
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {users.map((u) => (
              <label key={u.value} className="flex items-center gap-1">
                <input type="checkbox" checked={r.userIds.includes(u.value)} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, userIds: e.target.checked ? [...x.userIds, u.value] : x.userIds.filter((y) => y !== u.value) } : x)))} />
                {u.label}
              </label>
            ))}
          </div>
        </div>
      ))}
      <button type="button" className="justify-self-start text-sm font-semibold text-brand-dark underline" onClick={() => onChange([...value, { category: '', userIds: [] }])}>
        Ajouter une règle
      </button>
    </div>
  );
}

function CannedField({ value, onChange }: { value: { title: string; body: string }[]; onChange: (v: { title: string; body: string }[]) => void }) {
  return (
    <div className="grid gap-2">
      {value.map((r, i) => (
        <div key={i} className="grid gap-1 rounded-xl border border-line p-2 text-sm">
          <div className="flex gap-2">
            <input className="flex-1 rounded-lg border border-line px-2 py-1" placeholder="Titre" value={r.title} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
            <button type="button" className="text-xs text-err underline" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              Retirer
            </button>
          </div>
          <textarea rows={3} className="rounded-lg border border-line px-2 py-1" placeholder="Texte de la réponse" value={r.body} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} />
        </div>
      ))}
      <button type="button" className="justify-self-start text-sm font-semibold text-brand-dark underline" onClick={() => onChange([...value, { title: '', body: '' }])}>
        Ajouter une réponse type
      </button>
    </div>
  );
}
