import Link from 'next/link';
import { clientLogout, setInitialPassword } from '@/lib/espace-client/actions/client';
import { requirePasswordChangeClient } from '@/lib/espace-client/client-auth';
import { PASSWORD_MIN_LENGTH } from '@/lib/auth/password';
import { EcForm } from '@/components/espace-client/forms';
import { AuthCard } from '@/components/espace-client/ui';

export const metadata = { title: 'Choisissez votre mot de passe', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** Première connexion : le mot de passe temporaire reçu par e-mail doit être remplacé. */
export default async function FirstLoginPage() {
  const me = await requirePasswordChangeClient();
  return (
    <div className="container-site">
      <AuthCard
        title="Choisissez votre mot de passe"
        intro={<>Pour sécuriser le compte {me.email}, remplacez le mot de passe temporaire reçu par e-mail. Votre espace client sera accessible juste après.</>}
      >
        <EcForm action={setInitialPassword} submitLabel="Enregistrer et accéder à mon espace">
          <label htmlFor="password" className="field-label mt-0">
            Nouveau mot de passe ({PASSWORD_MIN_LENGTH} caractères minimum)
          </label>
          <input id="password" name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} required className="field-input" />
          <label htmlFor="confirm" className="field-label">
            Confirmation du mot de passe
          </label>
          <input id="confirm" name="confirm" type="password" autoComplete="new-password" required className="field-input" />
          <label className="mt-4 flex items-start gap-2 text-sm">
            <input type="checkbox" name="consent" className="mt-1" required />
            <span>
              J’accepte que mes données soient traitées pour la gestion de mon espace client (voir la{' '}
              <Link href="/confidentialite" className="link">
                politique de confidentialité
              </Link>
              ).
            </span>
          </label>
        </EcForm>
        <form action={clientLogout} className="mt-4">
          <button type="submit" className="text-sm font-semibold text-muted hover:text-navy">
            Se déconnecter
          </button>
        </form>
      </AuthCard>
    </div>
  );
}
