import Link from 'next/link';
import { notFound } from 'next/navigation';
import { clientSignup } from '@/lib/espace-client/actions/client';
import { getEcSettings } from '@/lib/espace-client/server';
import { PASSWORD_MIN_LENGTH } from '@/lib/auth/password';
import { EcForm } from '@/components/espace-client/forms';
import { AuthCard } from '@/components/espace-client/ui';

export const metadata = { title: 'Créer un compte client' };
// Dépend d'un réglage du back-office : jamais servie depuis un rendu statique.
export const dynamic = 'force-dynamic';

export default async function InscriptionPage() {
  const { selfSignup } = await getEcSettings();
  if (!selfSignup) notFound();
  return (
    <div className="container-site">
      <AuthCard title="Créer un compte" intro="Un e-mail de confirmation vous sera envoyé. La création d’un compte ne vaut pas souscription d’un contrat.">
        <EcForm action={clientSignup} submitLabel="Créer mon compte" hideOnSuccess>
          <div className="grid gap-x-3 sm:grid-cols-2">
            <div>
              <label htmlFor="firstName" className="field-label mt-0">
                Prénom
              </label>
              <input id="firstName" name="firstName" autoComplete="given-name" required className="field-input" />
            </div>
            <div>
              <label htmlFor="lastName" className="field-label sm:mt-0">
                Nom
              </label>
              <input id="lastName" name="lastName" autoComplete="family-name" required className="field-input" />
            </div>
          </div>
          <label htmlFor="email" className="field-label">
            Adresse e-mail
          </label>
          <input id="email" name="email" type="email" autoComplete="email" required className="field-input" />
          <label htmlFor="password" className="field-label">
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
        <p className="mt-5 text-sm">
          <Link href="/espace-client/connexion" className="link">
            J’ai déjà un compte
          </Link>
        </p>
      </AuthCard>
    </div>
  );
}
