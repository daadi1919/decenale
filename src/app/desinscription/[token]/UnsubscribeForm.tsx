'use client';

import { useActionState } from 'react';
import { unsubscribeAction } from './actions';

export function UnsubscribeForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(unsubscribeAction.bind(null, token), null as null | { ok: boolean; message: string });
  if (state?.ok) return <p role="status" className="mt-6 rounded-xl bg-emerald-50 px-4 py-3 font-semibold text-ok">{state.message}</p>;
  return (
    <form action={action} className="mt-6">
      <button type="submit" className="btn" disabled={pending}>
        {pending ? '…' : 'Confirmer la désinscription'}
      </button>
      {state && !state.ok && <p role="alert" className="mt-3 text-sm text-err">{state.message}</p>}
    </form>
  );
}
