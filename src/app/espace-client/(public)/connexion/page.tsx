import Link from 'next/link';
import { redirect } from 'next/navigation';
import { clientLogin } from '@/lib/espace-client/actions/client';
import { getCurrentClient } from '@/lib/espace-client/client-auth';
import { getEcSettings } from '@/lib/espace-client/server';
import { EcForm } from '@/components/espace-client/forms';
import { AuthCard } from '@/components/espace-client/ui';

export const metadata = { title: 'Connexion à l’espace client' };

export default async function ConnexionPage() {
  if (await getCurrentClient()) redirect('/espace-client');
  const { selfSignup } = await getEcSettings();
  return (
    <div className="container-site">
      <AuthCard title="Connexion" intro="Accédez à vos contrats, attestations et déclarations de sinistre.">
        <EcForm action={clientLogin} submitLabel="Se connecter">
          <label htmlFor="email" className="field-label mt-0">
            Adresse e-mail
          </label>
          <input id="email" name="email" type="email" autoComplete="email" required className="field-input" />
          <label htmlFor="password" className="field-label">
            Mot de passe
          </label>
          <input id="password" name="password" type="password" autoComplete="current-password" required className="field-input" />
        </EcForm>
        <div className="mt-5 flex flex-col gap-2 text-sm">
          <Link href="/espace-client/mot-de-passe-oublie" className="link">
            Mot de passe oublié ?
          </Link>
          {selfSignup ? (
            <Link href="/espace-client/inscription" className="link">
              Créer un compte
            </Link>
          ) : (
            <p className="text-muted">Votre accès est créé par le cabinet : vos identifiants vous sont envoyés par e-mail.</p>
          )}
        </div>
      </AuthCard>
    </div>
  );
}
