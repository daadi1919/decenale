import { desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { clientAccounts, clientSessions } from '@/lib/db/schema';
import { requireClient, currentSessionId } from '@/lib/espace-client/client-auth';
import { changePassword, closeOtherSessions, requestEmailChange, updateProfile } from '@/lib/espace-client/actions/client';
import { PASSWORD_MIN_LENGTH } from '@/lib/auth/password';
import { EcButton, EcForm } from '@/components/espace-client/forms';
import { EcCard, EcTitle, dateFr } from '@/components/espace-client/ui';

export const metadata = { title: 'Mon compte' };

export default async function ComptePage() {
  const me = await requireClient();
  const [acc] = await db.select().from(clientAccounts).where(eq(clientAccounts.id, me.id));
  const sessions = await db.select().from(clientSessions).where(eq(clientSessions.clientId, me.id)).orderBy(desc(clientSessions.lastSeenAt));
  const current = await currentSessionId();
  return (
    <>
      <EcTitle title="Mon compte" />
      <div className="grid gap-6 xl:grid-cols-2">
        <EcCard title="Mes informations">
          <EcForm action={updateProfile} submitLabel="Enregistrer">
            <div className="grid gap-x-3 sm:grid-cols-2">
              <div>
                <label htmlFor="firstName" className="field-label mt-0">
                  Prénom
                </label>
                <input id="firstName" name="firstName" defaultValue={acc?.firstName ?? ''} autoComplete="given-name" required className="field-input" />
              </div>
              <div>
                <label htmlFor="lastName" className="field-label sm:mt-0">
                  Nom
                </label>
                <input id="lastName" name="lastName" defaultValue={acc?.lastName ?? ''} autoComplete="family-name" required className="field-input" />
              </div>
            </div>
            <label htmlFor="phone" className="field-label">
              Téléphone
            </label>
            <input id="phone" name="phone" type="tel" defaultValue={acc?.phone ?? ''} autoComplete="tel" className="field-input" />
          </EcForm>
        </EcCard>
        <EcCard title="Adresse e-mail">
          <p className="text-sm">
            Adresse actuelle : <strong>{acc?.email}</strong>
          </p>
          {acc?.pendingEmail && <p className="mt-1 text-sm text-muted">En attente de confirmation : {acc.pendingEmail}</p>}
          <EcForm action={requestEmailChange} submitLabel="Modifier mon adresse" resetOnSuccess>
            <label htmlFor="email" className="field-label">
              Nouvelle adresse
            </label>
            <input id="email" name="email" type="email" autoComplete="email" required className="field-input" />
            <label htmlFor="currentEmailPw" className="field-label">
              Mot de passe actuel
            </label>
            <input id="currentEmailPw" name="current" type="password" autoComplete="current-password" required className="field-input" />
          </EcForm>
        </EcCard>
        <EcCard title="Mot de passe">
          <EcForm action={changePassword} submitLabel="Modifier le mot de passe" resetOnSuccess>
            <label htmlFor="current" className="field-label mt-0">
              Mot de passe actuel
            </label>
            <input id="current" name="current" type="password" autoComplete="current-password" required className="field-input" />
            <label htmlFor="password" className="field-label">
              Nouveau mot de passe ({PASSWORD_MIN_LENGTH} caractères minimum)
            </label>
            <input id="password" name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} required className="field-input" />
            <label htmlFor="confirm" className="field-label">
              Confirmation
            </label>
            <input id="confirm" name="confirm" type="password" autoComplete="new-password" required className="field-input" />
          </EcForm>
        </EcCard>
        <EcCard title="Sessions ouvertes">
          <ul className="divide-y divide-line text-sm">
            {sessions.map((s) => (
              <li key={s.id} className="py-2">
                <p className="truncate">{s.userAgent ?? 'Navigateur inconnu'}</p>
                <p className="text-xs text-muted">
                  Ouverte le {dateFr(s.createdAt, true)} {s.id === current && <strong className="text-ok">· session actuelle</strong>}
                </p>
              </li>
            ))}
          </ul>
          {sessions.length > 1 && (
            <div className="mt-3">
              <EcButton action={closeOtherSessions}>Fermer les autres sessions</EcButton>
            </div>
          )}
        </EcCard>
      </div>
    </>
  );
}
