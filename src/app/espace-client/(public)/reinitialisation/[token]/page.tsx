import Link from 'next/link';
import { resetPassword } from '@/lib/espace-client/actions/client';
import { peekClientToken } from '@/lib/espace-client/client-auth';
import { PASSWORD_MIN_LENGTH } from '@/lib/auth/password';
import { EcForm } from '@/components/espace-client/forms';
import { AuthCard } from '@/components/espace-client/ui';

export const metadata = { title: 'Nouveau mot de passe' };

export default async function ReinitialisationPage({ params }: PageProps<'/espace-client/reinitialisation/[token]'>) {
  const { token } = await params;
  const row = await peekClientToken(token, 'password_reset');
  if (!row) {
    return (
      <div className="container-site">
        <AuthCard title="Lien non valable" intro="Ce lien a expiré ou a déjà été utilisé.">
          <Link href="/espace-client/mot-de-passe-oublie" className="link">
            Demander un nouveau lien
          </Link>
        </AuthCard>
      </div>
    );
  }
  return (
    <div className="container-site">
      <AuthCard title="Choisissez un nouveau mot de passe">
        <EcForm action={resetPassword} submitLabel="Enregistrer" hideOnSuccess>
          <input type="hidden" name="token" value={token} />
          <label htmlFor="password" className="field-label mt-0">
            Nouveau mot de passe ({PASSWORD_MIN_LENGTH} caractères minimum)
          </label>
          <input id="password" name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} required className="field-input" />
          <label htmlFor="confirm" className="field-label">
            Confirmation
          </label>
          <input id="confirm" name="confirm" type="password" autoComplete="new-password" required className="field-input" />
        </EcForm>
        <p className="mt-5 text-sm">
          <Link href="/espace-client/connexion" className="link">
            Aller à la connexion
          </Link>
        </p>
      </AuthCard>
    </div>
  );
}
