import type { SessionUser } from '@/lib/auth/session';
import { hasChat } from '@/lib/assistance/server';
import { loadCandidates } from '@/lib/assistance/handoff';
import { setReferentAction } from '@/lib/assistance/actions';
import { Card } from '@/components/admin/ui';
import { ActionForm } from '@/components/admin/ActionForm';

/** Conseiller référent d'un client (affecté en priorité aux conversations d'assistance). */
export async function ReferentCard({ user, clientId, referentUserId }: { user: SessionUser; clientId: string; referentUserId: string | null }) {
  if (!(await hasChat(user, 'chat:supervise'))) return null;
  const agents = (await loadCandidates()).filter((a) => a.eligible);
  return (
    <Card title="Conseiller référent (assistance)">
      <ActionForm action={setReferentAction.bind(null, clientId)} submitLabel="Enregistrer" inlineSubmit submitClassName="btn-secondary btn-sm">
        <select name="referentUserId" defaultValue={referentUserId ?? ''} className="field-input min-h-0 py-1.5 text-sm" aria-label="Conseiller référent">
          <option value="">Aucun</option>
          {agents.map((a) => (
            <option key={a.userId} value={a.userId}>
              {a.name}
            </option>
          ))}
        </select>
      </ActionForm>
      <p className="mt-2 text-xs text-muted">Si le réglage est actif, les demandes de ce client lui sont confiées en priorité lorsqu’il est disponible.</p>
    </Card>
  );
}
