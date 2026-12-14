'use client';
/**
 * Aperçu du brouillon d'un questionnaire : le moteur (pur) tourne dans le navigateur, sans
 * aucune écriture. Les envois de fichiers et la sélection de contrat sont simulés.
 */
import { useMemo, useState } from 'react';
import { computeState, formatAnswer, validateAnswer } from '@/lib/espace-client/questionnaire/engine';
import type { EngineContext, QuestionDef, QuestionnaireDefinition, StoredAnswer } from '@/lib/espace-client/questionnaire/types';

const CTX: EngineContext = { contracts: [{ id: 'apercu-contrat', label: 'Contrat fictif (aperçu)' }] };

function Input({ q, onSubmit, error }: { q: QuestionDef; onSubmit: (raw: unknown) => void; error: string | null }) {
  const [text, setText] = useState('');
  const [multi, setMulti] = useState<string[]>([]);
  const [addr, setAddr] = useState({ line1: '', postalCode: '', city: '' });
  const [files, setFiles] = useState<string[]>([]);
  const send = (raw: unknown) => onSubmit(raw);
  let body: React.ReactNode;
  switch (q.type) {
    case 'info':
    case 'confirmation':
      body = (
        <button type="button" className="btn btn-sm" onClick={() => send(true)}>
          {q.type === 'info' ? 'Continuer' : 'Je confirme'}
        </button>
      );
      break;
    case 'yes_no':
      body = (
        <div className="flex gap-2">
          <button type="button" className="btn-secondary btn-sm" onClick={() => send(true)}>Oui</button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => send(false)}>Non</button>
        </div>
      );
      break;
    case 'single_choice':
    case 'contract_select': {
      const opts = q.type === 'contract_select' ? (CTX.contracts ?? []).map((c) => ({ value: c.id, label: c.label })) : (q.choices ?? []);
      body = (
        <div className="flex flex-wrap gap-2">
          {opts.map((c) => (
            <button key={c.value} type="button" className="btn-secondary btn-sm" onClick={() => send(c.value)}>{c.label}</button>
          ))}
        </div>
      );
      break;
    }
    case 'multiple_choice':
      body = (
        <div className="space-y-1">
          {(q.choices ?? []).map((c) => (
            <label key={c.value} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={multi.includes(c.value)} onChange={(e) => setMulti(e.target.checked ? [...multi, c.value] : multi.filter((x) => x !== c.value))} /> {c.label}
            </label>
          ))}
          <button type="button" className="btn btn-sm" onClick={() => send(multi)}>Valider</button>
        </div>
      );
      break;
    case 'address':
      body = (
        <div className="grid gap-2 sm:grid-cols-3">
          <input className="field-input sm:col-span-3" placeholder="Adresse" value={addr.line1} onChange={(e) => setAddr({ ...addr, line1: e.target.value })} />
          <input className="field-input" placeholder="Code postal" value={addr.postalCode} onChange={(e) => setAddr({ ...addr, postalCode: e.target.value })} />
          <input className="field-input sm:col-span-2" placeholder="Ville" value={addr.city} onChange={(e) => setAddr({ ...addr, city: e.target.value })} />
          <button type="button" className="btn btn-sm" onClick={() => send(addr)}>Valider</button>
        </div>
      );
      break;
    case 'file_upload':
    case 'image_upload':
      body = (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-secondary btn-sm" onClick={() => setFiles([...files, `fichier-${files.length + 1}`])}>
            Simuler un {q.type === 'image_upload' ? 'envoi de photo' : 'envoi de fichier'}
          </button>
          <span className="text-sm text-muted">{files.length} fichier(s)</span>
          <button type="button" className="btn btn-sm" onClick={() => send(files)}>Valider</button>
        </div>
      );
      break;
    default: {
      const type = q.type === 'date' ? 'date' : q.type === 'number' || q.type === 'amount' ? 'text' : q.type === 'email' ? 'email' : q.type === 'phone' ? 'tel' : 'text';
      body = (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
        >
          {q.type === 'long_text' ? (
            <textarea className="field-input" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          ) : (
            <input className="field-input max-w-sm" type={type} inputMode={q.type === 'number' || q.type === 'amount' ? 'decimal' : undefined} value={text} onChange={(e) => setText(e.target.value)} />
          )}
          <button className="btn btn-sm">Valider</button>
        </form>
      );
    }
  }
  return (
    <div className="mt-3">
      {body}
      {error && <p role="alert" className="mt-2 text-sm text-err">{error}</p>}
    </div>
  );
}

export function QuestionnairePreview({ def }: { def: QuestionnaireDefinition }) {
  const [answers, setAnswers] = useState<Record<string, StoredAnswer>>({});
  const [error, setError] = useState<string | null>(null);
  const state = useMemo(() => computeState(def, answers, CTX), [def, answers]);
  const byKey = useMemo(() => Object.fromEntries(def.questions.map((q) => [q.key, q])), [def]);
  const current = state.current ? byKey[state.current] : null;
  const answeredPath = state.path.filter((k) => answers[k]);

  const submit = (raw: unknown) => {
    if (!current) return;
    const r = validateAnswer(current, raw, CTX);
    if (!r.ok) return setError(r.error);
    setError(null);
    setAnswers({ ...answers, [current.key]: { value: r.value } });
  };
  const skip = () => {
    if (!current) return;
    setError(null);
    setAnswers({ ...answers, [current.key]: { value: null, skipped: true } });
  };
  const back = () => {
    const last = answeredPath[answeredPath.length - 1];
    if (!last) return;
    const next = { ...answers };
    delete next[last];
    setAnswers(next);
    setError(null);
  };

  if (!def.questions.length) return <p className="text-muted">Le brouillon ne contient aucune question.</p>;
  const pct = state.path.length ? Math.round((state.answered / state.path.length) * 100) : 0;

  return (
    <div className="space-y-4">
      <div className="h-2 overflow-hidden rounded-full bg-mist" aria-label={`Progression ${pct} %`}>
        <div className="h-full bg-navy" style={{ width: `${pct}%` }} />
      </div>
      {def.introMessage && <p className="max-w-xl rounded-2xl bg-white p-3 text-sm whitespace-pre-line shadow-sm">{def.introMessage}</p>}
      {answeredPath.map((k) => (
        <div key={k} className="space-y-1">
          <p className="max-w-xl rounded-2xl bg-white p-3 text-sm shadow-sm">{byKey[k]?.botMessage || byKey[k]?.label}</p>
          <p className="ml-auto max-w-xl rounded-2xl bg-navy p-3 text-right text-sm text-white">
            {answers[k]?.skipped ? 'Question passée' : formatAnswer(byKey[k]!, answers[k], CTX)}
          </p>
        </div>
      ))}
      {current ? (
        <div className="max-w-xl rounded-2xl border border-line bg-white p-4">
          <p className="font-semibold whitespace-pre-line">{current.botMessage || current.label}</p>
          {current.description && <p className="mt-1 text-sm text-muted">{current.description}</p>}
          <p className="mt-1 text-xs text-muted">
            <code>{current.key}</code> · {state.required[current.key] ? 'obligatoire' : 'facultative'}
          </p>
          <Input key={current.key} q={current} onSubmit={submit} error={error} />
          <div className="mt-3 flex gap-3 text-sm">
            {answeredPath.length > 0 && (
              <button type="button" className="link" onClick={back}>Question précédente</button>
            )}
            {!state.required[current.key] && current.type !== 'info' && (
              <button type="button" className="link" onClick={skip}>Passer</button>
            )}
          </div>
        </div>
      ) : (
        <div className="max-w-xl rounded-2xl border border-line bg-white p-4 text-sm">
          {def.endMessage && <p className="mb-2 whitespace-pre-line">{def.endMessage}</p>}
          <p className="font-bold">Fin du parcours{state.endedAt ? ` (règle « terminer » sur ${state.endedAt})` : ''}.</p>
          {state.missing.length > 0 && <p className="text-err">Réponses obligatoires manquantes : {state.missing.join(', ')}</p>}
          {state.documentRequests.length > 0 && (
            <>
              <p className="mt-2 font-semibold">Justificatifs qui seraient demandés :</p>
              <ul className="list-disc pl-5">
                {state.documentRequests.map((d) => (
                  <li key={`${d.questionKey}-${d.label}`}>{d.label}</li>
                ))}
              </ul>
            </>
          )}
          <div className="mt-3 flex gap-3">
            <button type="button" className="link" onClick={back}>Question précédente</button>
            <button type="button" className="link" onClick={() => setAnswers({})}>Recommencer</button>
          </div>
        </div>
      )}
    </div>
  );
}
