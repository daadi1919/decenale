'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { abandonDraftAction, answerQuestion, removeDraftFileAction, validateClaimAction } from '@/lib/espace-client/actions/client';
import { formatAnswer, type EngineState } from '@/lib/espace-client/questionnaire/engine';
import type { AddressValue, EngineContext, QuestionDef, QuestionnaireDefinition, StoredAnswer } from '@/lib/espace-client/questionnaire/types';
import { EcButton, FileChip, Uploader, type UploadedFile, type UploadLimits } from './forms';

type ChatFile = UploadedFile & { questionKey: string | null };

function Bot({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <span aria-hidden="true" className="mt-1 grid size-8 shrink-0 place-items-center rounded-full bg-navy text-xs font-bold text-white">
        A
      </span>
      <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white px-4 py-3 shadow-sm ring-1 ring-line">{children}</div>
    </div>
  );
}

function Me({ children, onEdit }: { children: React.ReactNode; onEdit?: () => void }) {
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-brand px-4 py-3 whitespace-pre-line text-white">{children}</div>
      {onEdit && (
        <button type="button" className="text-xs font-semibold text-brand hover:underline" onClick={onEdit}>
          Modifier
        </button>
      )}
    </div>
  );
}

const resolveDate = (v: string | undefined, today: string) => (v === 'today' ? today : v);

/** Saisie d'une réponse selon le type de question. */
function Widget({
  q,
  answer,
  ctx,
  today,
  required,
  pending,
  claimId,
  limits,
  files,
  onFiles,
  onRemoveFile,
  onSubmit,
}: {
  q: QuestionDef;
  answer?: StoredAnswer;
  ctx: EngineContext;
  today: string;
  required: boolean;
  pending: boolean;
  claimId: string;
  limits?: UploadLimits;
  files: ChatFile[];
  onFiles: (f: UploadedFile) => void;
  onRemoveFile: (id: string) => void;
  onSubmit: (value: unknown, skip?: boolean) => void;
}) {
  const prev = answer && !answer.skipped ? answer.value : undefined;
  const [text, setText] = useState(typeof prev === 'string' || typeof prev === 'number' ? String(prev) : '');
  const [multi, setMulti] = useState<string[]>(Array.isArray(prev) && q.type === 'multiple_choice' ? (prev as string[]) : []);
  const [addr, setAddr] = useState<AddressValue>(q.type === 'address' && prev && typeof prev === 'object' ? (prev as AddressValue) : { line1: '', city: '' });
  const [checked, setChecked] = useState(prev === true);
  const inputRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    (inputRef.current ?? areaRef.current)?.focus();
  }, []);

  const skip = !required && q.type !== 'info' && (
    <button type="button" className="link text-sm" disabled={pending} onClick={() => onSubmit(null, true)}>
      Passer cette question
    </button>
  );
  const form = (content: React.ReactNode, value: () => unknown) => (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(value());
      }}
    >
      {content}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-sm" disabled={pending}>
          {pending ? '…' : 'Valider'}
        </button>
        {skip}
      </div>
    </form>
  );
  const pill = 'rounded-full border border-brand px-4 py-2 text-left text-sm font-semibold text-brand hover:bg-sky aria-pressed:bg-brand aria-pressed:text-white disabled:opacity-60';

  switch (q.type) {
    case 'single_choice':
    case 'contract_select': {
      const options = q.type === 'contract_select' ? (ctx.contracts ?? []).map((c) => ({ value: c.id, label: c.label })) : (q.choices ?? []);
      return (
        <div className="space-y-3">
          {options.length === 0 && <p className="text-sm text-muted">Aucun choix disponible : contactez le cabinet.</p>}
          <div className="flex flex-wrap gap-2">
            {options.map((c) => (
              <button key={c.value} type="button" disabled={pending} onClick={() => onSubmit(c.value)} aria-pressed={prev === c.value} className={pill}>
                {c.label}
              </button>
            ))}
          </div>
          {skip}
        </div>
      );
    }
    case 'yes_no':
      return (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={pending} onClick={() => onSubmit(true)} aria-pressed={prev === true} className={`${pill} min-w-20 text-center`}>
            Oui
          </button>
          <button type="button" disabled={pending} onClick={() => onSubmit(false)} aria-pressed={prev === false} className={`${pill} min-w-20 text-center`}>
            Non
          </button>
          {skip}
        </div>
      );
    case 'multiple_choice':
      return form(
        <fieldset className="grid gap-2">
          <legend className="sr-only">{q.label}</legend>
          {(q.choices ?? []).map((c) => (
            <label key={c.value} className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2">
              <input type="checkbox" checked={multi.includes(c.value)} onChange={(e) => setMulti((m) => (e.target.checked ? [...m, c.value] : m.filter((x) => x !== c.value)))} />
              <span>{c.label}</span>
            </label>
          ))}
        </fieldset>,
        () => multi,
      );
    case 'long_text':
      return form(<textarea ref={areaRef} className="field-input min-h-32" aria-label={q.label} value={text} maxLength={q.validation?.maxLength ?? 10000} onChange={(e) => setText(e.target.value)} />, () => text);
    case 'short_text':
    case 'email':
    case 'phone':
    case 'number':
    case 'amount':
      return form(
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            className="field-input"
            aria-label={q.label}
            value={text}
            onChange={(e) => setText(e.target.value)}
            type={q.type === 'email' ? 'email' : q.type === 'phone' ? 'tel' : 'text'}
            inputMode={q.type === 'number' || q.type === 'amount' ? 'decimal' : q.type === 'phone' ? 'tel' : undefined}
            autoComplete={q.type === 'email' ? 'email' : q.type === 'phone' ? 'tel' : 'off'}
            maxLength={q.type === 'short_text' ? (q.validation?.maxLength ?? 500) : 254}
          />
          {q.type === 'amount' && (
            <span aria-hidden="true" className="font-bold text-muted">
              €
            </span>
          )}
        </div>,
        () => text,
      );
    case 'date':
      return form(
        <input ref={inputRef} type="date" className="field-input max-w-56" aria-label={q.label} value={text} min={resolveDate(q.validation?.minDate, today)} max={resolveDate(q.validation?.maxDate, today)} onChange={(e) => setText(e.target.value)} />,
        () => text,
      );
    case 'address':
      return form(
        <div className="grid gap-2 sm:grid-cols-2">
          <input ref={inputRef} className="field-input sm:col-span-2" placeholder="Adresse" aria-label="Adresse" autoComplete="address-line1" value={addr.line1} onChange={(e) => setAddr({ ...addr, line1: e.target.value })} />
          <input className="field-input sm:col-span-2" placeholder="Complément (facultatif)" aria-label="Complément d’adresse" autoComplete="address-line2" value={addr.line2 ?? ''} onChange={(e) => setAddr({ ...addr, line2: e.target.value })} />
          <input className="field-input" placeholder="Code postal" aria-label="Code postal" autoComplete="postal-code" value={addr.postalCode ?? ''} onChange={(e) => setAddr({ ...addr, postalCode: e.target.value })} />
          <input className="field-input" placeholder="Ville" aria-label="Ville" autoComplete="address-level2" value={addr.city} onChange={(e) => setAddr({ ...addr, city: e.target.value })} />
          <input className="field-input sm:col-span-2" placeholder="Pays (facultatif)" aria-label="Pays" autoComplete="country-name" value={addr.country ?? ''} onChange={(e) => setAddr({ ...addr, country: e.target.value })} />
        </div>,
        () => addr,
      );
    case 'info':
      return (
        <button type="button" className="btn btn-sm" disabled={pending} onClick={() => onSubmit(true)}>
          {pending ? '…' : 'Continuer'}
        </button>
      );
    case 'confirmation':
      return form(
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span>Je confirme</span>
        </label>,
        () => checked,
      );
    case 'file_upload':
    case 'image_upload': {
      const mine = files.filter((f) => f.questionKey === q.key);
      return (
        <div className="space-y-3">
          {mine.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {mine.map((f) => (
                <FileChip key={f.id} file={f} onRemove={() => onRemoveFile(f.id)} />
              ))}
            </div>
          )}
          {limits && <Uploader claimId={claimId} context="question" questionKey={q.key} limits={limits} count={mine.length} onUploaded={onFiles} />}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-sm" disabled={pending || !mine.length} onClick={() => onSubmit(mine.map((f) => f.id))}>
              {pending ? '…' : 'Continuer'}
            </button>
            {skip}
          </div>
        </div>
      );
    }
  }
}

/** Valeur affichée immédiatement (la valeur normalisée par le serveur est relue au rechargement). */
function normalizeLocal(q: QuestionDef, v: unknown): unknown {
  if (q.type === 'number' || q.type === 'amount') {
    const n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : v;
  }
  return typeof v === 'string' ? v.trim() : v;
}

export function ClaimChat({
  claimId,
  def,
  initialAnswers,
  initialState,
  initialFiles,
  ctx,
  limits,
  validationText,
  today,
}: {
  claimId: string;
  def: QuestionnaireDefinition;
  initialAnswers: Record<string, StoredAnswer>;
  initialState: EngineState;
  initialFiles: ChatFile[];
  ctx: EngineContext;
  limits: Record<string, UploadLimits>;
  validationText: string;
  today: string;
}) {
  const router = useRouter();
  const [answers, setAnswers] = useState(initialAnswers);
  const [state, setState] = useState(initialState);
  const [files, setFiles] = useState(initialFiles);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [accepted, setAccepted] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[] | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const byKey = useMemo(() => Object.fromEntries(def.questions.map((q) => [q.key, q])), [def]);
  const fileNames = useMemo(() => Object.fromEntries(files.map((f) => [f.id, f.filename])), [files]);
  const active = editing ?? state.current;
  const total = Math.max(state.path.filter((k) => byKey[k]?.type !== 'info').length, 1);
  const done = state.path.filter((k) => byKey[k]?.type !== 'info' && answers[k]).length;
  const pct = Math.round((Math.min(done, total) / total) * 100);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [active, state.current]);

  function submit(key: string, value: unknown, skip = false) {
    setError(null);
    start(async () => {
      const res = await answerQuestion(claimId, key, value, skip);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setAnswers((a) => ({ ...a, [key]: skip ? { value: null, skipped: true } : { value: normalizeLocal(byKey[key]!, value) } }));
      setState(res.state);
      setEditing(null);
      if (byKey[key]?.type === 'contract_select') router.refresh();
    });
  }

  function removeFile(id: string) {
    setError(null);
    start(async () => {
      const r = await removeDraftFileAction(claimId, id);
      if (!r.ok) {
        setError(r.message ?? 'Suppression impossible.');
        return;
      }
      const f = files.find((x) => x.id === id);
      setFiles((fs) => fs.filter((x) => x.id !== id));
      const qk = f?.questionKey;
      if (qk) {
        const rest = ((answers[qk]?.value as string[] | undefined) ?? []).filter((x) => x !== id);
        setAnswers((a) => {
          const n = { ...a };
          if (rest.length) n[qk] = { value: rest };
          else delete n[qk];
          return n;
        });
        if (!rest.length && state.path.includes(qk) && answers[qk]) setEditing(qk);
      }
    });
  }

  function validate() {
    setError(null);
    setValidationErrors(null);
    start(async () => {
      const r = await validateClaimAction(claimId, accepted);
      if (!r.ok) {
        setError(r.message ?? 'Validation impossible.');
        setValidationErrors(r.errors ?? null);
        return;
      }
      router.refresh();
    });
  }

  const activeIdx = active ? state.path.indexOf(active) : -1;
  const shown = active && activeIdx >= 0 ? state.path.slice(0, activeIdx + 1) : state.path;
  const after = editing && activeIdx >= 0 ? state.path.slice(activeIdx + 1).filter((k) => answers[k]) : [];
  const previousKey = (() => {
    const idx = activeIdx >= 0 ? activeIdx : state.path.length;
    for (let i = idx - 1; i >= 0; i--) {
      const k = state.path[i]!;
      if (answers[k] && byKey[k]?.type !== 'info') return k;
    }
    return null;
  })();

  const renderTurn = (key: string) => {
    const q = byKey[key];
    if (!q) return null;
    const a = answers[key];
    const isActive = key === active;
    return (
      <div key={key} className="space-y-3">
        <Bot>
          <p className="font-semibold whitespace-pre-line">{q.botMessage?.trim() || q.label}</p>
          {q.description && <p className="mt-1 text-sm whitespace-pre-line text-muted">{q.description}</p>}
          {!state.required[key] && q.type !== 'info' && <p className="mt-1 text-xs text-muted">Facultatif</p>}
        </Bot>
        {isActive ? (
          <div className="rounded-2xl bg-mist p-3 sm:ml-10 sm:p-4">
            <Widget
              key={`${key}-${editing ? 'e' : 'n'}`}
              q={q}
              answer={a}
              ctx={ctx}
              today={today}
              required={Boolean(state.required[key])}
              pending={pending}
              claimId={claimId}
              limits={limits[key]}
              files={files}
              onFiles={(f) => setFiles((fs) => [...fs, { ...f, questionKey: key }])}
              onRemoveFile={removeFile}
              onSubmit={(v, skip) => submit(key, v, skip)}
            />
            {error && (
              <p role="alert" className="field-error">
                {error}
              </p>
            )}
            {editing && (
              <button type="button" className="link mt-2 text-sm" onClick={() => setEditing(null)}>
                Annuler la modification
              </button>
            )}
          </div>
        ) : a && q.type !== 'info' ? (
          <Me onEdit={pending ? undefined : () => setEditing(key)}>{formatAnswer(q, a, ctx, fileNames) || '—'}</Me>
        ) : null}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="sticky top-0 z-10 -mx-4 bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:ring-1 sm:ring-line">
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="font-semibold">Progression</span>
          <span className="text-muted">
            {Math.min(done, total)} / {total} réponse{total > 1 ? 's' : ''}
          </span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-mist" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progression de la déclaration">
          <div className="h-full bg-brand transition-all" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-2 text-xs text-muted">Vos réponses sont enregistrées automatiquement : vous pouvez reprendre plus tard.</p>
      </div>

      {def.introMessage && (
        <Bot>
          <p className="whitespace-pre-line">{def.introMessage}</p>
        </Bot>
      )}
      {shown.map(renderTurn)}
      {after.map(renderTurn)}

      {!active && (
        <div className="space-y-4">
          <Bot>
            <p className="whitespace-pre-line">{def.endMessage?.trim() || 'Vérifiez le récapitulatif ci-dessous avant de valider votre déclaration.'}</p>
          </Bot>
          <section aria-labelledby="recap" className="rounded-2xl border border-line bg-white p-4 sm:p-5">
            <h2 id="recap" className="text-lg font-extrabold">
              Récapitulatif
            </h2>
            <dl className="mt-3 divide-y divide-line">
              {state.path.map((k) => {
                const q = byKey[k]!;
                if (q.type === 'info') return null;
                return (
                  <div key={k} className="grid gap-1 py-3 sm:grid-cols-[1fr_1.2fr_auto] sm:gap-4">
                    <dt className="text-sm font-semibold">{q.label}</dt>
                    <dd className="text-sm whitespace-pre-line">{formatAnswer(q, answers[k], ctx, fileNames) || <span className="text-muted">Sans réponse</span>}</dd>
                    <dd>
                      <button type="button" className="link text-sm" onClick={() => setEditing(k)}>
                        Modifier
                      </button>
                    </dd>
                  </div>
                );
              })}
            </dl>
            {state.documentRequests.length > 0 && (
              <div className="mt-4 rounded-xl bg-sky px-4 py-3 text-sm">
                <p className="font-semibold">Documents qui vous seront demandés après validation :</p>
                <ul className="mt-1 list-disc pl-5">
                  {state.documentRequests.map((d) => (
                    <li key={d.questionKey + d.label}>{d.label}</li>
                  ))}
                </ul>
              </div>
            )}
            {validationText && (
              <label className="mt-4 flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
                <span className="whitespace-pre-line">{validationText}</span>
              </label>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button type="button" className="btn" disabled={pending || (Boolean(validationText) && !accepted)} onClick={validate}>
                {pending ? 'Validation…' : 'Valider ma déclaration'}
              </button>
              <Link href="/espace-client/sinistres" className="link text-sm">
                Terminer plus tard
              </Link>
            </div>
            {error && (
              <div role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-err">
                {error}
                {validationErrors && (
                  <ul className="mt-1 list-disc pl-5 font-normal">
                    {validationErrors.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <p className="mt-3 text-xs text-muted">Après validation, la déclaration ne peut plus être modifiée. Vous pourrez ajouter des informations ou des documents dans les échanges.</p>
          </section>
        </div>
      )}

      <div ref={endRef} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <div className="flex flex-wrap gap-3">
          {previousKey && (
            <button type="button" className="btn-secondary btn-sm" disabled={pending} onClick={() => setEditing(previousKey)}>
              ← Question précédente
            </button>
          )}
          <Link href="/espace-client/sinistres" className="btn-secondary btn-sm">
            Enregistrer et quitter
          </Link>
        </div>
        <EcButton
          action={() => abandonDraftAction(claimId)}
          className="text-sm font-semibold text-err hover:underline"
          confirmLabel="Confirmer l’abandon du brouillon"
          onDone={(r) => {
            if (r.ok) router.push('/espace-client/sinistres');
          }}
        >
          Abandonner ce brouillon
        </EcButton>
      </div>
    </div>
  );
}
