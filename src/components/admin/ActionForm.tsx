'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ActionResult } from '@/lib/admin/action-result';

/**
 * Formulaire relié à une Server Action renvoyant un ActionResult.
 * Affiche le message de retour et redirige après une création (`redirectTo` + id).
 */
export function ActionForm({
  action,
  children,
  submitLabel = 'Enregistrer',
  redirectTo,
  className = '',
  resetOnSuccess = false,
  submitClassName = 'btn btn-sm',
  inlineSubmit = false,
}: {
  action: (prev: ActionResult, data: FormData) => Promise<ActionResult>;
  children: ReactNode;
  submitLabel?: string;
  redirectTo?: string;
  className?: string;
  resetOnSuccess?: boolean;
  submitClassName?: string;
  inlineSubmit?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, { ok: false });
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const [shown, setShown] = useState<ActionResult | null>(null);

  useEffect(() => {
    if (state === null || (state.ok === false && !state.message && !state.errors)) return;
    setShown(state);
    if (state.ok && state.id && redirectTo) router.replace(`${redirectTo}/${state.id}`);
    if (state.ok && resetOnSuccess) ref.current?.reset();
    const t = setTimeout(() => setShown((s) => (s?.ok ? null : s)), 5000);
    return () => clearTimeout(t);
  }, [state, redirectTo, router, resetOnSuccess]);

  const feedback = shown && (shown.message || shown.errors?.length) && (
    <div role={shown.ok ? 'status' : 'alert'} className={`rounded-xl px-4 py-3 text-sm font-semibold ${shown.ok ? 'bg-emerald-50 text-ok' : 'bg-red-50 text-err'}`}>
      {shown.message}
      {shown.errors && shown.errors.length > 0 && (
        <ul className="mt-1 list-disc pl-5 font-normal">
          {shown.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <form ref={ref} action={formAction} className={className}>
      {children}
      {inlineSubmit ? (
        <button type="submit" className={submitClassName} disabled={pending}>
          {pending ? '…' : submitLabel}
        </button>
      ) : (
        <div className="sticky bottom-0 z-10 -mx-1 mt-6 flex flex-wrap items-center gap-3 bg-mist/95 px-1 py-3 backdrop-blur">
          <button type="submit" className={submitClassName} disabled={pending}>
            {pending ? 'Enregistrement…' : submitLabel}
          </button>
          <div className="min-w-0 flex-1">{feedback}</div>
        </div>
      )}
      {inlineSubmit && feedback && <div className="mt-2">{feedback}</div>}
    </form>
  );
}

/** Bouton de suppression en deux temps (sans boîte de dialogue native). */
export function DangerButton({ action, label = 'Supprimer', confirmLabel = 'Confirmer la suppression' }: { action: () => Promise<ActionResult | void>; label?: string; confirmLabel?: string }) {
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {armed ? (
        <>
          <button
            type="button"
            disabled={pending}
            className="cursor-pointer rounded-full bg-err px-4 py-2 text-sm font-bold text-white hover:bg-red-800"
            onClick={async () => {
              setPending(true);
              const res = await action();
              setPending(false);
              if (res && !res.ok) setError(res.message ?? 'Action impossible.');
              setArmed(false);
            }}
          >
            {pending ? '…' : confirmLabel}
          </button>
          <button type="button" className="cursor-pointer text-sm text-muted underline" onClick={() => setArmed(false)}>
            Annuler
          </button>
        </>
      ) : (
        <button type="button" className="cursor-pointer rounded-full border border-red-200 px-4 py-2 text-sm font-bold text-err hover:bg-red-50" onClick={() => setArmed(true)}>
          {label}
        </button>
      )}
      {error && <span role="alert" className="text-sm text-err">{error}</span>}
    </span>
  );
}
