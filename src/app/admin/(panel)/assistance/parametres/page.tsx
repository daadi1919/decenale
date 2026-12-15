import { getChatSettings, requireChat } from '@/lib/assistance/server';
import { CHAT_PERMISSIONS, HANDOFF_REASONS, PRIORITIES } from '@/lib/assistance/config';
import { saveSettingsSection } from '@/lib/assistance/actions';
import { Card, PageHeader } from '@/components/admin/ui';
import { SettingsSectionForm } from '@/components/admin/assistance/parts';

export const metadata = { title: 'Paramètres – Assistance' };

export default async function SettingsPage() {
  const user = await requireChat('chat:settings');
  const s = await getChatSettings();
  return (
    <>
      <PageHeader title="Paramètres de l’assistance" description="Chaque section s’enregistre séparément. Les canaux restent désactivés tant que vous ne les activez pas." />
      <div className="grid gap-6">
        <Card title="Canaux">
          <SettingsSectionForm
            action={saveSettingsSection.bind(null, 'channels')}
            initial={s.channels}
            fields={[
              { key: 'public', label: 'Afficher l’assistant sur le site public', type: 'checkbox', help: 'Visiteurs non connectés : réponses générales uniquement, aucune donnée client.' },
              { key: 'client', label: 'Activer l’assistance dans l’espace client', type: 'checkbox', help: 'Client connecté : réponses pouvant utiliser ses propres contrats et dossiers.' },
            ]}
          />
        </Card>
        <Card title="Apparence et accueil">
          <SettingsSectionForm
            action={saveSettingsSection.bind(null, 'appearance')}
            initial={s.appearance}
            fields={[
              { key: 'botName', label: 'Nom de l’assistant', type: 'text' },
              { key: 'welcome', label: 'Message d’accueil (site public)', type: 'textarea' },
              { key: 'clientWelcome', label: 'Message d’accueil (espace client)', type: 'textarea', help: 'Accepte {{client.prenom}}.' },
              {
                key: 'accent',
                label: 'Couleur',
                type: 'select',
                options: [
                  { value: 'brand', label: 'Couleur principale de la charte' },
                  { value: 'navy', label: 'Bleu marine de la charte' },
                ],
              },
              {
                key: 'position',
                label: 'Position du bouton',
                type: 'select',
                options: [
                  { value: 'right', label: 'En bas à droite' },
                  { value: 'left', label: 'En bas à gauche' },
                ],
              },
              { key: 'suggestions', label: 'Suggestions proposées aux visiteurs (une par ligne)', type: 'lines' },
              { key: 'clientSuggestions', label: 'Suggestions proposées aux clients (une par ligne)', type: 'lines' },
            ]}
          />
        </Card>
        <Card title="Seuils de confiance">
          <SettingsSectionForm
            action={saveSettingsSection.bind(null, 'thresholds')}
            initial={s.thresholds}
            fields={[
              { key: 'direct', label: 'Réponse directe à partir de (sur 100)', type: 'number', min: 1, max: 100 },
              { key: 'clarify', label: 'Demande de précision à partir de (sur 100)', type: 'number', min: 1, max: 100, help: 'En dessous : l’assistant indique ne pas avoir compris et propose de reformuler ou un conseiller.' },
              { key: 'margin', label: 'Écart minimal entre les deux meilleures réponses', type: 'number', min: 0, max: 50, help: 'Si l’écart est plus faible, l’assistant demande de choisir au lieu de trancher.' },
              { key: 'maxChoices', label: 'Choix proposés lors d’une précision', type: 'number', min: 2, max: 5 },
            ]}
          />
        </Card>
        <Card title="Transfert vers un conseiller">
          <SettingsSectionForm
            action={saveSettingsSection.bind(null, 'handoff')}
            initial={s.handoff}
            fields={[
              { key: 'maxClarifications', label: 'Demandes de précision successives avant transfert', type: 'number', min: 1, max: 10 },
              { key: 'maxFailures', label: 'Incompréhensions successives avant transfert', type: 'number', min: 1, max: 10 },
              { key: 'autoOnFailures', label: 'Transférer automatiquement (sinon : proposer le transfert)', type: 'checkbox' },
              { key: 'enabledReasons', label: 'Motifs de transfert actifs', type: 'multicheck', options: HANDOFF_REASONS.map((r) => ({ value: r.value, label: r.label })) },
              { key: 'requestPhrases', label: 'Expressions de demande de conseiller', type: 'lines' },
              { key: 'complaintPhrases', label: 'Expressions de réclamation', type: 'lines' },
              { key: 'unhelpfulPhrases', label: 'Expressions d’insatisfaction', type: 'lines' },
              { key: 'urgentPhrases', label: 'Expressions d’urgence', type: 'lines' },
              { key: 'complaintPriority', label: 'Priorité d’une réclamation', type: 'select', options: PRIORITIES.map((p) => ({ value: p.value, label: p.label })) },
              { key: 'queueMessage', label: 'Message de mise en attente', type: 'textarea', help: 'Ne promettez pas de délai que l’équipe ne peut garantir.' },
              { key: 'outOfHoursMessage', label: 'Message hors horaires', type: 'textarea' },
              { key: 'takeoverMessage', label: 'Message de prise en charge', type: 'text', help: 'Accepte {{conseiller}}.' },
            ]}
          />
        </Card>
        <Card title="Apprentissage">
          <SettingsSectionForm
            action={saveSettingsSection.bind(null, 'learning')}
            initial={s.learning}
            fields={[
              { key: 'autoBoost', label: 'Ajuster le classement selon les avis (borné)', type: 'checkbox' },
              { key: 'maxBoost', label: 'Ajustement maximal (points)', type: 'number', min: 0, max: 15 },
              { key: 'minFeedback', label: 'Avis minimum avant ajustement', type: 'number', min: 1, max: 100 },
              { key: 'autoVariants', label: 'Ajouter automatiquement les formulations confirmées (informations non sensibles)', type: 'checkbox' },
              { key: 'variantSupport', label: 'Conversations distinctes nécessaires', type: 'number', min: 2, max: 50 },
              { key: 'fourEyes', label: 'Information sensible : validation par une autre personne que l’auteur', type: 'checkbox' },
            ]}
          />
        </Card>
        <Card title="Conversations et conservation">
          <SettingsSectionForm
            action={saveSettingsSection.bind(null, 'conversation')}
            initial={s.conversation}
            fields={[
              { key: 'reopenDays', label: 'Réouverture possible pendant (jours, 0 = jamais)', type: 'number', min: 0, max: 90 },
              {
                key: 'reopenTo',
                label: 'Conversation rouverte confiée à',
                type: 'select',
                options: [
                  { value: 'human', label: 'Un conseiller' },
                  { value: 'bot', label: 'L’assistant' },
                ],
              },
              { key: 'autoCloseDays', label: 'Clôture automatique après inactivité (jours)', type: 'number', min: 1, max: 365 },
              { key: 'retentionDays', label: 'Durée de conservation (jours, 0 = illimitée)', type: 'number', min: 0, max: 3650, help: 'Au-delà : conversations de visiteurs supprimées, contenu des conversations clients effacé (la trace reste).' },
              { key: 'askSatisfaction', label: 'Demander une note de satisfaction à la résolution', type: 'checkbox' },
            ]}
          />
        </Card>
        {user.role === 'admin' && (
          <Card title="Droits par rôle (administrateurs : tous les droits)">
            <SettingsSectionForm
              action={saveSettingsSection.bind(null, 'rolePermissions')}
              initial={s.rolePermissions}
              fields={[
                {
                  key: 'rolePermissions',
                  label: 'Droits',
                  type: 'perms',
                  roles: [
                    { value: 'editor', label: 'Éditeur' },
                    { value: 'sales', label: 'Commercial' },
                  ],
                  options: CHAT_PERMISSIONS.map((p) => ({ value: p.value, label: p.label })),
                },
              ]}
            />
          </Card>
        )}
      </div>
    </>
  );
}
