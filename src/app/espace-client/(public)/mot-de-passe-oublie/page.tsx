import Link from 'next/link';
import { requestPasswordReset } from '@/lib/espace-client/actions/client';
import { EcForm } from '@/components/espace-client/forms';
import { AuthCard } from '@/components/espace-client/ui';

export const metadata = { title: 'Mot de passe oublié' };

export default function MotDePasseOubliePage() {
  return (
    <div className="container-site">
      <AuthCard title="Mot de passe oublié" intro="Indiquez votre adresse e-mail : si un compte actif y correspond, vous recevrez un lien pour choisir un nouveau mot de passe.">
        <EcForm action={requestPasswordReset} submitLabel="Recevoir un lien" hideOnSuccess>
          <label htmlFor="email" className="field-label mt-0">
            Adresse e-mail
          </label>
          <input id="email" name="email" type="email" autoComplete="email" required className="field-input" />
        </EcForm>
        <p className="mt-5 text-sm">
          <Link href="/espace-client/connexion" className="link">
            Retour à la connexion
          </Link>
        </p>
      </AuthCard>
    </div>
  );
}
