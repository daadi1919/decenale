'use client';

import { useActionState, useRef, useState, useTransition, type ReactNode } from 'react';
import type { ActionResult } from '@/lib/admin/action-result';

export function Feedback({ result }: { result: ActionResult | null }) {
  if (!result || (!result.message && !result.errors?.length)) return null;
  return (
    <div role={result.ok ? 'status' : 'alert'} className={`mt-4 rounded-xl px-4 py-3 text-sm font-semibold ${result.ok ? 'bg-emerald-50 text-ok' : 'bg-red-50 text-err'}`}>
      {result.message}
      {result.errors && result.errors.length > 0 && (
        <ul className="mt-1 list-disc pl-5 font-normal">
          {result.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Formulaire relié à une Server Action renvoyant un ActionResult. */
export function EcForm({
  action,
  children,
  submitLabel,
  className = '',
  resetOnSuccess = false,
  hideOnSuccess = false,
}: {
  action: (prev: ActionResult, data: FormData) => Promise<ActionResult>;
  children: ReactNode;
  submitLabel: string;
  className?: string;
  resetOnSuccess?: boolean;
  hideOnSuccess?: boolean;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(async (prev: ActionResult, fd: FormData) => {
    const res = await action(prev, fd);
    if (res.ok && resetOnSuccess) ref.current?.reset();
    return res;
  }, { ok: false });
  if (hideOnSuccess && state.ok) return <Feedback result={state} />;
  return (
    <form ref={ref} action={formAction} className={className}>
      {children}
      <button type="submit" className="btn mt-5 w-full sm:w-auto" disabled={pending}>
        {pending ? 'Veuillez patienter…' : submitLabel}
      </button>
      <Feedback result={state} />
    </form>
  );
}

/** Bouton déclenchant une action sans formulaire (avec confirmation en deux temps si demandé). */
export function EcButton({ action, children, className = 'btn-secondary btn-sm', confirmLabel, onDone }: { action: () => Promise<ActionResult>; children: ReactNode; className?: string; confirmLabel?: string; onDone?: (r: ActionResult) => void }) {
  const [pending, start] = useTransition();
  const [armed, setArmed] = useState(false);
  const [res, setRes] = useState<ActionResult | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        className={className}
        disabled={pending}
        onClick={() => {
          if (confirmLabel && !armed) return setArmed(true);
          setArmed(false);
          start(async () => {
            const r = await action();
            setRes(r);
            onDone?.(r);
          });
        }}
      >
        {pending ? '…' : armed ? confirmLabel : children}
      </button>
      {armed && (
        <button type="button" className="link text-sm" onClick={() => setArmed(false)}>
          Annuler
        </button>
      )}
      {res?.message && (
        <span role={res.ok ? 'status' : 'alert'} className={`text-sm ${res.ok ? 'text-ok' : 'text-err'}`}>
          {res.message}
        </span>
      )}
    </span>
  );
}

export interface UploadedFile {
  id: string;
  filename: string;
  contentType: string;
  size: number;
}

export interface UploadLimits {
  accept: string[];
  maxBytes: number;
  maxFiles: number;
  imagesOnly: boolean;
  capture: boolean;
}

const fmt = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} Ko` : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`);

/** Envoi de fichiers avec progression (XMLHttpRequest) et accès à l'appareil photo sur mobile. */
export function Uploader({
  claimId,
  context,
  questionKey,
  limits,
  count,
  onUploaded,
}: {
  claimId: string;
  context: 'question' | 'reply';
  questionKey?: string;
  limits: UploadLimits;
  count: number;
  onUploaded: (f: UploadedFile) => void;
}) {
  const [items, setItems] = useState<{ id: number; name: string; progress: number; error?: string }[]>([]);
  const seq = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const remaining = Math.max(0, limits.maxFiles - count);
  const accept = limits.imagesOnly ? limits.accept.filter((t) => t.startsWith('image/')).join(',') || 'image/*' : limits.accept.join(',');

  if (!limits.accept.length) {
    return <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">L’envoi de fichiers n’est pas encore ouvert par le cabinet.</p>;
  }

  function send(file: File) {
    const id = ++seq.current;
    setItems((s) => [...s, { id, name: file.name, progress: 0 }]);
    const update = (patch: Partial<{ progress: number; error: string }>) => setItems((s) => s.map((it) => (it.id === id ? { ...it, ...patch } : it)));
    if (file.size > limits.maxBytes) return update({ error: `Fichier trop lourd (${fmt(limits.maxBytes)} maximum).` });
    const fd = new FormData();
    fd.append('file', file);
    fd.append('claimId', claimId);
    fd.append('context', context);
    if (questionKey) fd.append('questionKey', questionKey);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/espace-client/fichiers');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) update({ progress: Math.round((e.loaded / e.total) * 100) });
    };
    xhr.onerror = () => update({ error: 'Envoi interrompu. Vérifiez votre connexion et réessayez.' });
    xhr.onload = () => {
      let body: { ok?: boolean; error?: string; file?: UploadedFile } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* réponse non JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300 && body.ok && body.file) {
        onUploaded(body.file);
        setItems((s) => s.filter((it) => it.id !== id));
      } else update({ error: body.error ?? 'Envoi refusé.' });
    };
    xhr.send(fd);
  }

  function pick(list: FileList | null) {
    if (!list) return;
    Array.from(list).slice(0, remaining).forEach(send);
    if (fileRef.current) fileRef.current.value = '';
    if (camRef.current) camRef.current.value = '';
  }

  return (
    <div className="space-y-2">
      {remaining > 0 ? (
        <div className="flex flex-wrap gap-2">
          <label className="btn-secondary btn-sm cursor-pointer">
            {limits.imagesOnly ? 'Choisir des photos' : 'Choisir des fichiers'}
            <input ref={fileRef} type="file" className="sr-only" multiple={remaining > 1} accept={accept} onChange={(e) => pick(e.currentTarget.files)} />
          </label>
          {(limits.capture || limits.imagesOnly) && limits.accept.some((t) => t.startsWith('image/')) && (
            <label className="btn-secondary btn-sm cursor-pointer sm:hidden">
              Prendre une photo
              <input ref={camRef} type="file" className="sr-only" accept="image/*" capture="environment" onChange={(e) => pick(e.currentTarget.files)} />
            </label>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted">Nombre maximal de fichiers atteint.</p>
      )}
      <p className="text-xs text-muted">
        {fmt(limits.maxBytes)} maximum par fichier · {limits.maxFiles} fichier{limits.maxFiles > 1 ? 's' : ''} au plus
      </p>
      {items.map((it) => (
        <div key={it.id} className="rounded-xl border border-line bg-white px-3 py-2 text-sm">
          <div className="flex justify-between gap-2">
            <span className="truncate">{it.name}</span>
            <span className={it.error ? 'text-err' : 'text-muted'}>{it.error ? 'Erreur' : `${it.progress} %`}</span>
          </div>
          {!it.error && (
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-mist" role="progressbar" aria-valuenow={it.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`Envoi de ${it.name}`}>
              <div className="h-full bg-brand transition-all" style={{ width: `${it.progress}%` }} />
            </div>
          )}
          {it.error && (
            <p className="mt-1 text-err">
              {it.error}{' '}
              <button type="button" className="link" onClick={() => setItems((s) => s.filter((x) => x.id !== it.id))}>
                Fermer
              </button>
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

/** Vignette ou lien d'un fichier privé. */
export function FileChip({ file, onRemove, base = '/espace-client/fichiers' }: { file: UploadedFile; onRemove?: () => void; base?: string }) {
  const href = `${base}/${file.id}`;
  return (
    <span className="inline-flex max-w-full items-center gap-2 rounded-xl border border-line bg-white px-2 py-1.5 text-sm">
      {file.contentType.startsWith('image/') && !file.contentType.includes('hei') ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={href} alt="" className="size-10 rounded-lg object-cover" />
      ) : (
        <span aria-hidden="true" className="grid size-10 place-items-center rounded-lg bg-mist text-[0.65rem] font-bold text-navy">
          {file.filename.split('.').pop()?.toUpperCase()}
        </span>
      )}
      <a href={href} target="_blank" rel="noopener" className="truncate font-semibold text-navy underline-offset-2 hover:underline">
        {file.filename}
      </a>
      <span className="text-xs whitespace-nowrap text-muted">{fmt(file.size)}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} className="ml-1 rounded-full px-2 text-err hover:bg-red-50" aria-label={`Retirer ${file.filename}`}>
          ×
        </button>
      )}
    </span>
  );
}
