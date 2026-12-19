import type { Metadata } from 'next';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { mailMessages, mailSuppressions } from '@/lib/db/schema';
import { verifyUnsubscribeToken } from '@/lib/emailing/crypto';
import { maskEmail } from '@/lib/emailing/engine/unsubscribe';
import { getMailSettings } from '@/lib/emailing/server';
import { UnsubscribeForm } from './UnsubscribeForm';

export const metadata: Metadata = { title: 'Désinscription', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/**
 * Page publique, sans connexion. La désinscription demande un clic de confirmation (les
 * antivirus de messagerie qui ouvrent les liens ne désinscrivent donc personne par erreur).
 */
export default async function UnsubscribePage({ params }: PageProps<'/desinscription/[token]'>) {
  const { token } = await params;
  const id = verifyUnsubscribeToken(token);
  const [m] = id ? await db.select({ email: mailMessages.toEmailNormalized }).from(mailMessages).where(eq(mailMessages.id, id)) : [];
  const [already] = m ? await db.select({ id: mailSuppressions.id }).from(mailSuppressions).where(eq(mailSuppressions.emailNormalized, m.email)) : [];
  const s = await getMailSettings();
  return (
    <main className="grid flex-1 place-items-center bg-mist px-4 py-16">
      <div className="w-full max-w-md rounded-2xl border border-line bg-white p-8 text-center">
        <h1 className="text-2xl font-black">Désinscription</h1>
        {!m ? (
          <p className="mt-4 text-muted">Ce lien de désinscription est invalide ou a expiré. Vous pouvez répondre directement à l’e-mail reçu pour demander votre désinscription.</p>
        ) : already ? (
          <p className="mt-4 text-muted">L’adresse {maskEmail(m.email)} ne reçoit plus nos communications commerciales.</p>
        ) : (
          <>
            <p className="mt-4 text-muted">
              Ne plus recevoir les communications commerciales de {s.general.companyName || 'notre société'} à l’adresse <strong>{maskEmail(m.email)}</strong> ?
            </p>
            <UnsubscribeForm token={token} />
          </>
        )}
        {s.general.companyName && <p className="mt-8 text-xs text-muted">{[s.general.companyName, s.general.legalAddress].filter(Boolean).join(' — ')}</p>}
      </div>
    </main>
  );
}
