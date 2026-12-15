'use client';

import { useActionState } from 'react';
import { loginAction } from '@/lib/auth/actions';

export function LoginForm({ next = '/admin' }: { next?: string }) {
  const [state, action, pending] = useActionState(loginAction, {});
  return (
    <form action={action} className="grid">
      <input type="hidden" name="next" value={next} />
      <label htmlFor="email" className="field-label mt-0">E-mail</label>
      <input id="email" name="email" type="email" autoComplete="username" required className="field-input" />
      <label htmlFor="password" className="field-label">Mot de passe</label>
      <input id="password" name="password" type="password" autoComplete="current-password" required className="field-input" />
      {state.error && <p role="alert" className="field-error">{state.error}</p>}
      <button type="submit" className="btn mt-6" disabled={pending}>{pending ? 'Connexion…' : 'Se connecter'}</button>
    </form>
  );
}
