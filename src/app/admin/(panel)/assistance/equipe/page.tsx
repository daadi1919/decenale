import { asc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatAgents, chatIntents } from '@/lib/db/schema';
import { getChatSettings, requireChat } from '@/lib/assistance/server';
import { loadCandidates } from '@/lib/assistance/handoff';
import { isOpenAt } from '@/lib/assistance/config';
import { saveAgentAction, saveSettingsSection } from '@/lib/assistance/actions';
import { Badge, Card, Empty, PageHeader } from '@/components/admin/ui';
import { ActionForm } from '@/components/admin/ActionForm';
import { SettingsSectionForm } from '@/components/admin/assistance/parts';

export const metadata = { title: 'Équipe – Assistance' };
const field = 'field-input min-h-0 py-1.5 text-sm';

export default async function TeamPage() {
  await requireChat('chat:supervise');
  const [settings, candidates, agents, categories] = await Promise.all([
    getChatSettings(),
    loadCandidates(),
    db.select().from(chatAgents),
    db.selectDistinct({ category: chatIntents.category }).from(chatIntents).orderBy(asc(chatIntents.category)),
  ]);
  const eligible = candidates.filter((c) => c.eligible);
  const open = isOpenAt(settings.hours, new Date());
  const users = eligible.map((c) => ({ value: c.userId, label: c.name }));
  return (
    <>
      <PageHeader
        title="Équipe"
        description={`Collaborateurs habilités à traiter les conversations (droit « Traiter les conversations »). Service actuellement ${open ? 'ouvert' : 'fermé'} selon les horaires.`}
      />
      <h2 className="mb-3 text-lg font-extrabold">Collaborateurs ({eligible.length})</h2>
      {eligible.length === 0 ? (
        <Empty>Aucun collaborateur habilité. Les administrateurs le sont toujours ; les autres rôles se règlent dans Paramètres › Droits.</Empty>
      ) : (
        <ul className="mb-8 grid gap-3 lg:grid-cols-2">
          {eligible.map((c) => {
            const a = agents.find((x) => x.userId === c.userId);
            return (
              <li key={c.userId} className="rounded-2xl border border-line bg-white p-4">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-navy">{c.name}</span>
                  {c.available ? <Badge tone="bg-emerald-100 text-emerald-800">Disponible</Badge> : <Badge>Indisponible</Badge>}
                  <span className="text-xs text-muted">
                    {c.load} conversation(s) en cours{c.maxActive ? ` / ${c.maxActive}` : ''}
                  </span>
                </div>
                <ActionForm action={saveAgentAction.bind(null, c.userId)} submitLabel="Enregistrer" submitClassName="btn-secondary btn-sm" className="grid gap-2 sm:grid-cols-2">
                  <label className="grid gap-1 text-xs font-semibold">
                    Nom affiché au client
                    <input name="displayName" maxLength={80} defaultValue={a?.displayName ?? ''} placeholder={c.name} className={field} />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold">
                    Charge maximale (0 = illimitée)
                    <input name="maxActive" type="number" min={0} max={200} defaultValue={a?.maxActive ?? 0} className={field} />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold sm:col-span-2">
                    Spécialités (catégories, séparées par des virgules)
                    <input name="specialties" defaultValue={(a?.specialties ?? []).join(', ')} className={field} />
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" name="available" defaultChecked={a?.available ?? true} />
                    Disponible
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" name="receivesEmails" defaultChecked={a?.receivesEmails ?? true} />
                    Reçoit les e-mails de transfert
                  </label>
                </ActionForm>
              </li>
            );
          })}
        </ul>
      )}

      <Card className="mb-6" title="Affectation">
        <SettingsSectionForm
          action={saveSettingsSection.bind(null, 'assignment')}
          initial={settings.assignment}
          fields={[
            {
              key: 'mode',
              label: 'Mode',
              type: 'select',
              options: [
                { value: 'auto', label: 'Affectation automatique au collaborateur le plus adapté' },
                { value: 'queue', label: 'File commune : un collaborateur prend la conversation' },
              ],
            },
            { key: 'preferReferent', label: 'Affecter en priorité le conseiller référent du client', type: 'checkbox' },
            {
              key: 'rules',
              label: 'Compétences par catégorie',
              type: 'rules',
              options: users,
              help: `Catégories existantes : ${categories.map((c) => c.category).filter(Boolean).join(', ') || 'aucune'}.`,
            },
            { key: 'targetMinutes', label: 'Délai cible de prise en charge (minutes, 0 = pas d’escalade)', type: 'number', min: 0, max: 10080 },
            { key: 'escalationEmails', label: 'Adresses prévenues en cas de dépassement', type: 'emails' },
            { key: 'fallbackEmails', label: 'Adresses prévenues en plus des collaborateurs habilités', type: 'emails' },
            {
              key: 'emailHistory',
              label: 'Historique inclus dans l’e-mail de transfert',
              type: 'select',
              options: [
                { value: 'none', label: 'Aucun (lien vers l’administration uniquement)' },
                { value: 'last', label: 'Derniers messages, données personnelles masquées' },
                { value: 'full', label: 'Toute la conversation, données personnelles masquées' },
              ],
            },
            { key: 'emailHistoryMessages', label: 'Nombre de messages (option « derniers messages »)', type: 'number', min: 1, max: 30 },
          ]}
        />
      </Card>
      <Card title="Horaires du service">
        <SettingsSectionForm
          action={saveSettingsSection.bind(null, 'hours')}
          initial={settings.hours}
          fields={[
            { key: 'timezone', label: 'Fuseau horaire', type: 'text' },
            { key: 'week', label: 'Semaine', type: 'week', help: 'En dehors des horaires, le client est informé que sa demande sera traitée au retour des conseillers.' },
          ]}
        />
      </Card>
    </>
  );
}
