'use client';

import { useMemo, useState } from 'react';
import { PROVIDER_OPERATIONS, SCENARIO_SERVICES, STEP_TYPES, validateDefinition } from '@/lib/assistance/scenario';

/**
 * Éditeur visuel des étapes d'un scénario. Produit la définition JSON (champ caché
 * « definition ») ; la cohérence est vérifiée en direct puis à la publication côté serveur.
 */
type Rule = { var: string; op: string; value: string };
type Opt = { value: string; label: string; next: string };
type S = {
  id: string;
  type: string;
  text: string;
  key: string;
  required: boolean;
  options: Opt[];
  next: string;
  constraint: string;
  maxFiles: number;
  match: string;
  rules: Rule[];
  then: string;
  else: string;
  service?: string;
  operation?: string;
  onFailure: string;
  onReject: string;
  reason: string;
  priority: string;
};

const blank = (n: number): S => ({ id: `etape${n}`, type: 'message', text: '', key: '', required: true, options: [], next: '', constraint: '', maxFiles: 5, match: 'all', rules: [], then: '', else: '', onFailure: '', onReject: '', reason: '', priority: '' });
const OPS = [
  { value: 'eq', label: 'est égal à' },
  { value: 'neq', label: 'est différent de' },
  { value: 'contains', label: 'contient' },
  { value: 'gt', label: 'est supérieur à' },
  { value: 'lt', label: 'est inférieur à' },
  { value: 'empty', label: 'est vide' },
  { value: 'not_empty', label: 'est renseigné' },
];
const input = 'rounded-lg border border-line px-2 py-1 text-sm';

export function StepEditor({ initial }: { initial: unknown }) {
  const start = useMemo(() => {
    const raw = (initial as { steps?: Partial<S>[] })?.steps ?? [];
    return raw.map((s, i) => ({ ...blank(i + 1), ...s, options: (s.options ?? []).map((o) => ({ ...o, next: o.next ?? '' })), rules: s.rules ?? [] }) as S);
  }, [initial]);
  const [steps, setSteps] = useState<S[]>(start);
  const clean = steps.map((s) => {
    const o: Record<string, unknown> = { ...s };
    if (!s.service) delete o.service;
    if (!s.operation) delete o.operation;
    return o;
  });
  const json = JSON.stringify({ steps: clean });
  const check = steps.length ? validateDefinition({ steps: clean }) : { ok: false as const, errors: ['Ajoutez au moins une étape.'] };
  const ids = steps.map((s) => s.id);
  const up = (i: number, patch: Partial<S>) => setSteps((a) => a.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, d: number) =>
    setSteps((a) => {
      const b = [...a];
      const [x] = b.splice(i, 1);
      b.splice(i + d, 0, x!);
      return b;
    });
  const target = (value: string, onChange: (v: string) => void, labelText: string) => (
    <label className="grid gap-0.5 text-xs">
      {labelText}
      <select className={input} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">(étape suivante dans la liste)</option>
        {ids.map((x) => (
          <option key={x} value={x}>
            {x}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="grid gap-3">
      <input type="hidden" name="definition" value={json} />
      <ol className="grid gap-3">
        {steps.map((s, i) => {
          const info = STEP_TYPES.find((t) => t.value === s.type);
          return (
            <li key={i} className="rounded-2xl border border-line bg-white p-4">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-muted">{i + 1}.</span>
                <input className={`${input} w-36 font-mono`} value={s.id} onChange={(e) => up(i, { id: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') })} aria-label="Identifiant de l’étape" />
                <select className={input} value={s.type} onChange={(e) => up(i, { type: e.target.value })} aria-label="Type d’étape">
                  {STEP_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <span className="ml-auto flex gap-1 text-xs">
                  <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="rounded border border-line px-2 disabled:opacity-40" aria-label="Monter">
                    ↑
                  </button>
                  <button type="button" disabled={i === steps.length - 1} onClick={() => move(i, 1)} className="rounded border border-line px-2 disabled:opacity-40" aria-label="Descendre">
                    ↓
                  </button>
                  <button type="button" onClick={() => setSteps((a) => a.filter((_, j) => j !== i))} className="rounded border border-red-200 px-2 text-err">
                    Retirer
                  </button>
                </span>
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                {s.type !== 'condition' && s.type !== 'provider' && (
                  <label className="grid gap-0.5 text-xs md:col-span-2">
                    {info?.interactive ? 'Question posée' : 'Texte affiché'} (accepte {'{{reponse.cle}}'})
                    <textarea rows={2} className={input} value={s.text} onChange={(e) => up(i, { text: e.target.value })} />
                  </label>
                )}
                {(info?.interactive || s.type === 'service' || s.type === 'provider') && s.type !== 'confirm' && (
                  <label className="grid gap-0.5 text-xs">
                    Clé de la réponse
                    <input className={`${input} font-mono`} value={s.key} onChange={(e) => up(i, { key: e.target.value.replace(/[^\w-]/g, '') })} />
                  </label>
                )}
                {info?.interactive && s.type !== 'confirm' && (
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" checked={s.required} onChange={(e) => up(i, { required: e.target.checked })} />
                    Réponse obligatoire
                  </label>
                )}
                {s.type === 'date' && (
                  <label className="grid gap-0.5 text-xs">
                    Contrainte
                    <select className={input} value={s.constraint} onChange={(e) => up(i, { constraint: e.target.value })}>
                      <option value="">Aucune</option>
                      <option value="past">Date passée ou du jour</option>
                      <option value="future">Date future ou du jour</option>
                    </select>
                  </label>
                )}
                {(s.type === 'upload' || s.type === 'photos') && (
                  <label className="grid gap-0.5 text-xs">
                    Nombre maximal de fichiers
                    <input type="number" min={1} max={20} className={input} value={s.maxFiles} onChange={(e) => up(i, { maxFiles: Number(e.target.value) || 1 })} />
                  </label>
                )}
                {(s.type === 'single' || s.type === 'multiple') && (
                  <div className="grid gap-1 md:col-span-2">
                    <span className="text-xs">Options</span>
                    {s.options.map((o, k) => (
                      <div key={k} className="flex flex-wrap gap-1">
                        <input className={`${input} w-28 font-mono`} placeholder="valeur" value={o.value} onChange={(e) => up(i, { options: s.options.map((x, j) => (j === k ? { ...x, value: e.target.value } : x)) })} />
                        <input className={`${input} flex-1`} placeholder="libellé" value={o.label} onChange={(e) => up(i, { options: s.options.map((x, j) => (j === k ? { ...x, label: e.target.value } : x)) })} />
                        {s.type === 'single' && (
                          <select className={input} value={o.next} onChange={(e) => up(i, { options: s.options.map((x, j) => (j === k ? { ...x, next: e.target.value } : x)) })} aria-label="Étape suivante pour cette option">
                            <option value="">(suite normale)</option>
                            {ids.map((x) => (
                              <option key={x} value={x}>
                                → {x}
                              </option>
                            ))}
                          </select>
                        )}
                        <button type="button" className="text-xs text-err" onClick={() => up(i, { options: s.options.filter((_, j) => j !== k) })}>
                          ✕
                        </button>
                      </div>
                    ))}
                    <button type="button" className="justify-self-start text-xs font-semibold text-brand-dark underline" onClick={() => up(i, { options: [...s.options, { value: '', label: '', next: '' }] })}>
                      Ajouter une option
                    </button>
                  </div>
                )}
                {s.type === 'condition' && (
                  <div className="grid gap-1 md:col-span-2">
                    <label className="flex items-center gap-2 text-xs">
                      Combinaison
                      <select className={input} value={s.match} onChange={(e) => up(i, { match: e.target.value })}>
                        <option value="all">toutes les règles</option>
                        <option value="any">au moins une règle</option>
                      </select>
                    </label>
                    {s.rules.map((r, k) => (
                      <div key={k} className="flex flex-wrap gap-1">
                        <input className={`${input} w-32 font-mono`} placeholder="clé" value={r.var} onChange={(e) => up(i, { rules: s.rules.map((x, j) => (j === k ? { ...x, var: e.target.value } : x)) })} />
                        <select className={input} value={r.op} onChange={(e) => up(i, { rules: s.rules.map((x, j) => (j === k ? { ...x, op: e.target.value } : x)) })}>
                          {OPS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                        <input className={`${input} flex-1`} placeholder="valeur" value={r.value} onChange={(e) => up(i, { rules: s.rules.map((x, j) => (j === k ? { ...x, value: e.target.value } : x)) })} />
                        <button type="button" className="text-xs text-err" onClick={() => up(i, { rules: s.rules.filter((_, j) => j !== k) })}>
                          ✕
                        </button>
                      </div>
                    ))}
                    <button type="button" className="justify-self-start text-xs font-semibold text-brand-dark underline" onClick={() => up(i, { rules: [...s.rules, { var: '', op: 'eq', value: '' }] })}>
                      Ajouter une règle
                    </button>
                    <div className="grid gap-2 md:grid-cols-2">
                      {target(s.then, (v) => up(i, { then: v }), 'Si vrai, aller à')}
                      {target(s.else, (v) => up(i, { else: v }), 'Sinon, aller à')}
                    </div>
                  </div>
                )}
                {s.type === 'service' && (
                  <label className="grid gap-0.5 text-xs">
                    Service métier
                    <select className={input} value={s.service ?? ''} onChange={(e) => up(i, { service: e.target.value })}>
                      <option value="">Choisir…</option>
                      {SCENARIO_SERVICES.map((x) => (
                        <option key={x.value} value={x.value}>
                          {x.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {s.type === 'provider' && (
                  <label className="grid gap-0.5 text-xs">
                    Opération du fournisseur (selon le contrat ou le dossier choisi)
                    <select className={input} value={s.operation ?? ''} onChange={(e) => up(i, { operation: e.target.value })}>
                      <option value="">Choisir…</option>
                      {PROVIDER_OPERATIONS.map((x) => (
                        <option key={x} value={x}>
                          {x}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {s.type === 'handoff' && (
                  <>
                    <label className="grid gap-0.5 text-xs">
                      Motif transmis au conseiller
                      <input className={input} value={s.reason} onChange={(e) => up(i, { reason: e.target.value })} />
                    </label>
                    <label className="grid gap-0.5 text-xs">
                      Priorité
                      <select className={input} value={s.priority} onChange={(e) => up(i, { priority: e.target.value })}>
                        <option value="">Normale</option>
                        <option value="low">Basse</option>
                        <option value="high">Haute</option>
                        <option value="urgent">Urgente</option>
                      </select>
                    </label>
                  </>
                )}
                {!['condition', 'handoff', 'end'].includes(s.type) && target(s.next, (v) => up(i, { next: v }), 'Étape suivante')}
                {['service', 'provider', 'contract', 'claim'].includes(s.type) && target(s.onFailure, (v) => up(i, { onFailure: v }), 'En cas d’échec ou d’indisponibilité')}
                {s.type === 'confirm' && target(s.onReject, (v) => up(i, { onReject: v }), 'Si le client corrige, reprendre à')}
              </div>
            </li>
          );
        })}
      </ol>
      <button type="button" className="btn-secondary btn-sm justify-self-start" onClick={() => setSteps((a) => [...a, blank(a.length + 1)])}>
        Ajouter une étape
      </button>
      <div role="status" className={`rounded-xl px-4 py-3 text-sm ${check.ok ? 'bg-emerald-50 text-ok' : 'bg-amber-50 text-amber-900'}`}>
        {check.ok ? 'Définition cohérente : elle peut être publiée.' : (
          <>
            Points à corriger avant publication :
            <ul className="mt-1 list-disc pl-5">
              {check.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
