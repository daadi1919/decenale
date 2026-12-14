import Link from 'next/link';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { clientAccounts } from '@/lib/db/schema';
import { activateAccount } from '@/lib/espace-client/actions/client';
import { peekClientToken } from '@/lib/espace-client/client-auth';
import { PASSWORD_MIN_LENGTH } from '@/lib/auth/password';
import { EcForm } from '@/components/espace-client/forms';
import { AuthCard } from '@/components/espace-client/ui';

export const metadata = { title: 'Activation de votre espace client' };

export default async function ActivationPage({ params }: PageProps<'/espace-client/activation/[token]'>) {
  const { token } = await params;
  const row = await peekClientToken(token, 'activation');
  const [acc] = row ? await db.select({ email: clientAccounts.email, status: clientAccounts.status }).from(clientAccounts).where(eq(clientAccounts.id, row.clientId)) : [];
  if (!row || !acc || acc.status === 'suspended') {
    return (
      <div className="container-site">
        <AuthCard title="Lien non valable" intro="Ce lien d’activation a expiré ou a déjà été utilisé. Demandez un nouveau lien au cabinet.">
          <Link href="/espace-client/connexion" className="link">
            Aller à la connexion
          </Link>
        </AuthCard>
      </div>
    );
  }
  return (
    <div className="container-site">
      <AuthCard title="Activez votre espace client" intro={<>Choisissez le mot de passe du compte {acc.email}.</>}>
        <EcForm action={activateAccount} submitLabel="Activer mon compte">
          <input type="hidden" name="token" value={token} />
          <label htmlFor="password" className="field-label mt-0">
            Mot de passe ({PASSWORD_MIN_LENGTH} caractères minimum)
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
              <Link href="/politique-de-confidentialite" className="link">
                politique de confidentialité
              </Link>
              ).
            </span>
          </label>
        </EcForm>
      </AuthCard>
    </div>
  );
}
