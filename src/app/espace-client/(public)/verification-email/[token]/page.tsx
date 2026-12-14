import Link from 'next/link';
import { confirmEmail } from '@/lib/espace-client/actions/client';
import { peekClientToken } from '@/lib/espace-client/client-auth';
import { EcForm } from '@/components/espace-client/forms';
import { AuthCard } from '@/components/espace-client/ui';

export const metadata = { title: 'Confirmation de votre adresse e-mail' };

/** La confirmation se fait par un clic explicite (un simple chargement de la page ne consomme pas le lien). */
export default async function VerificationEmailPage({ params }: PageProps<'/espace-client/verification-email/[token]'>) {
  const { token } = await params;
  const row = await peekClientToken(token, 'email_verification');
  if (!row) {
    return (
      <div className="container-site">
        <AuthCard title="Lien non valable" intro="Ce lien de confirmation a expiré ou a déjà été utilisé.">
          <Link href="/espace-client/connexion" className="link">
            Aller à la connexion
          </Link>
        </AuthCard>
      </div>
    );
  }
  return (
    <div className="container-site">
      <AuthCard title="Confirmez votre adresse e-mail" intro={<>Adresse à confirmer : {row.email}</>}>
        <EcForm action={confirmEmail} submitLabel="Confirmer cette adresse" hideOnSuccess>
          <input type="hidden" name="token" value={token} />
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
