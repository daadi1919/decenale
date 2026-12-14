import { getCurrentUser } from '@/lib/auth/session';
import { can, ROLE_LABELS } from '@/lib/auth/permissions';
import { getVeilleSettings, requireVeille } from '@/lib/veille/server';
import { listPriorities, listStatuses, scoringConfig } from '@/lib/veille/queries';
import {
  deleteCriterionAction,
  deletePriorityAction,
  deleteStatusAction,
  deleteThresholdAction,
  saveCriterionAction,
  savePriorityAction,
  saveStatusAction,
  saveThresholdAction,
  saveVeilleSettingsAction,
} from '@/lib/veille/actions/settings';
import { VEILLE_PERMISSIONS } from '@/lib/veille/permissions';
import { RULE_OPERATORS, SCORING_FIELDS } from '@/lib/veille/types';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { Card, Empty, PageHeader } from '@/components/admin/ui';

const ROLES = ['editor', 'sales'] as const;

export default async function VeilleSettingsPage() {
  await requireVeille('veille:scoring');
  const user = await getCurrentUser();
  const isAdmin = Boolean(user && can(user.role, 'settings:write'));
  const [settings, priorities, statuses, { criteria, thresholds }] = await Promise.all([getVeilleSettings(), listPriorities(), listStatuses(), scoringConfig()]);
  const t = settings.technical;

  return (
    <>
      <PageHeader title="Paramètres de la veille" description="Aucune priorité, aucun statut, aucun critère ni seuil n’est prédéfini : le score n’est calculé que lorsque des critères actifs existent." />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Priorités">
          {priorities.length === 0 && <Empty>Aucune priorité.</Empty>}
          <ul className="grid gap-3">
            {priorities.map((p) => (
              <li key={p.id} className="flex flex-wrap items-end gap-2">
                <ActionForm action={savePriorityAction.bind(null, p.id)} inlineSubmit submitLabel="Enregistrer" className="flex flex-wrap items-end gap-2 text-sm">
                  <input name="label" defaultValue={p.label} required className="field-input w-40" aria-label="Libellé" />
                  <input name="rank" type="number" defaultValue={p.rank} className="field-input w-20" aria-label="Rang" />
                  <input name="color" type="color" defaultValue={p.color ?? '#e2e8f0'} aria-label="Couleur" />
                </ActionForm>
                <DangerButton action={deletePriorityAction.bind(null, p.id)} />
              </li>
            ))}
          </ul>
          <ActionForm action={savePriorityAction.bind(null, null)} resetOnSuccess inlineSubmit submitLabel="Ajouter" className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4 text-sm">
            <input name="label" placeholder="Nouvelle priorité" required className="field-input w-40" aria-label="Libellé" />
            <input name="rank" type="number" placeholder="Rang" required className="field-input w-20" aria-label="Rang" />
            <input name="color" type="color" defaultValue="#e2e8f0" aria-label="Couleur" />
          </ActionForm>
        </Card>

        <Card title="Statuts des opportunités (colonnes du Kanban)">
          {statuses.length === 0 && <Empty>Aucun statut.</Empty>}
          <ul className="grid gap-3">
            {statuses.map((s) => (
              <li key={s.id} className="flex flex-wrap items-end gap-2">
                <ActionForm action={saveStatusAction.bind(null, s.id)} inlineSubmit submitLabel="Enregistrer" className="flex flex-wrap items-end gap-2 text-sm">
                  <input name="label" defaultValue={s.label} required className="field-input w-40" aria-label="Libellé" />
                  <input name="position" type="number" defaultValue={s.position} className="field-input w-20" aria-label="Position" />
                  <input name="color" type="color" defaultValue={s.color ?? '#e2e8f0'} aria-label="Couleur" />
                  <label className="flex items-center gap-1 self-center">
                    <input type="checkbox" name="closed" defaultChecked={s.closed} /> Clôturé
                  </label>
                </ActionForm>
                <DangerButton action={deleteStatusAction.bind(null, s.id)} />
              </li>
            ))}
          </ul>
          <ActionForm action={saveStatusAction.bind(null, null)} resetOnSuccess inlineSubmit submitLabel="Ajouter" className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4 text-sm">
            <input name="label" placeholder="Nouveau statut" required className="field-input w-40" aria-label="Libellé" />
            <input name="position" type="number" placeholder="Position" required className="field-input w-20" aria-label="Position" />
            <input name="color" type="color" defaultValue="#e2e8f0" aria-label="Couleur" />
            <label className="flex items-center gap-1 self-center">
              <input type="checkbox" name="closed" /> Clôturé
            </label>
          </ActionForm>
        </Card>
      </div>

      <Card title="Critères de scoring" className="mt-6">
        <p className="mb-3 text-sm text-muted">Le score est la somme des pondérations des critères actifs vérifiés. Pour « fait partie de », séparez les valeurs par des virgules.</p>
        {criteria.length === 0 && <Empty>Aucun critère : le score n’est pas calculé.</Empty>}
        <ul className="grid gap-3">
          {criteria.map((cr) => (
            <li key={cr.id} className="flex flex-wrap items-end gap-2">
              <ActionForm action={saveCriterionAction.bind(null, cr.id)} inlineSubmit submitLabel="Enregistrer" className="flex flex-wrap items-end gap-2 text-sm">
                <input name="name" defaultValue={cr.name} required className="field-input w-44" aria-label="Nom" />
                <select name="field" defaultValue={cr.condition.field} className="field-input" aria-label="Champ">
                  {SCORING_FIELDS.map((f) => (
                    <option key={f.value} value={f.value}>{f.label}</option>
                  ))}
                </select>
                <select name="operator" defaultValue={cr.condition.operator} className="field-input" aria-label="Opérateur">
                  {RULE_OPERATORS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
                <input name="value" defaultValue={cr.condition.value ?? ''} className="field-input w-36" aria-label="Valeur" />
                <input name="weight" type="number" defaultValue={cr.weight} required className="field-input w-20" aria-label="Pondération" />
                <label className="flex items-center gap-1 self-center">
                  <input type="checkbox" name="enabled" defaultChecked={cr.enabled} /> Actif
                </label>
                <input type="hidden" name="description" value={cr.description} />
              </ActionForm>
              <DangerButton action={deleteCriterionAction.bind(null, cr.id)} />
            </li>
          ))}
        </ul>
        <ActionForm action={saveCriterionAction.bind(null, null)} resetOnSuccess inlineSubmit submitLabel="Ajouter le critère" className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4 text-sm">
          <input name="name" placeholder="Nom du critère" required className="field-input w-44" aria-label="Nom" />
          <select name="field" required defaultValue="" className="field-input" aria-label="Champ">
            <option value="" disabled>Champ…</option>
            {SCORING_FIELDS.map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
          <select name="operator" required defaultValue="" className="field-input" aria-label="Opérateur">
            <option value="" disabled>Opérateur…</option>
            {RULE_OPERATORS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <input name="value" placeholder="Valeur" className="field-input w-36" aria-label="Valeur" />
          <input name="weight" type="number" placeholder="Pondération" required className="field-input w-28" aria-label="Pondération" />
          <label className="flex items-center gap-1 self-center">
            <input type="checkbox" name="enabled" defaultChecked /> Actif
          </label>
        </ActionForm>
      </Card>

      <Card title="Seuils de qualification" className="mt-6">
        <p className="mb-3 text-sm text-muted">Le seuil le plus élevé atteint par le score détermine la priorité et la qualification de l’entreprise.</p>
        {priorities.length === 0 ? (
          <p className="text-sm text-muted">Créez d’abord des priorités.</p>
        ) : (
          <>
            {thresholds.length === 0 && <Empty>Aucun seuil : les entreprises ne sont pas qualifiées automatiquement.</Empty>}
            <ul className="grid gap-3">
              {thresholds.map((th) => (
                <li key={th.id} className="flex flex-wrap items-end gap-2">
                  <ActionForm action={saveThresholdAction.bind(null, th.id)} inlineSubmit submitLabel="Enregistrer" className="flex flex-wrap items-end gap-2 text-sm">
                    <span className="self-center">Score ≥</span>
                    <input name="minScore" type="number" defaultValue={th.minScore} required className="field-input w-24" aria-label="Score minimal" />
                    <select name="priorityId" defaultValue={th.priorityId} className="field-input" aria-label="Priorité">
                      {priorities.map((p) => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1 self-center">
                      <input type="checkbox" name="qualifies" defaultChecked={th.qualifies} /> Qualifie l’entreprise
                    </label>
                  </ActionForm>
                  <DangerButton action={deleteThresholdAction.bind(null, th.id)} />
                </li>
              ))}
            </ul>
            <ActionForm action={saveThresholdAction.bind(null, null)} resetOnSuccess inlineSubmit submitLabel="Ajouter le seuil" className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4 text-sm">
              <span className="self-center">Score ≥</span>
              <input name="minScore" type="number" required className="field-input w-24" aria-label="Score minimal" />
              <select name="priorityId" required defaultValue="" className="field-input" aria-label="Priorité">
                <option value="" disabled>Priorité…</option>
                {priorities.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
              <label className="flex items-center gap-1 self-center">
                <input type="checkbox" name="qualifies" defaultChecked /> Qualifie l’entreprise
              </label>
            </ActionForm>
          </>
        )}
      </Card>

      {isAdmin ? (
        <ActionForm action={saveVeilleSettingsAction} className="mt-6 grid gap-6">
          <Card title="Droits des rôles sur la veille">
            <p className="mb-3 text-sm text-muted">Les administrateurs ont tous les droits. Aucun droit n’est accordé par défaut aux autres rôles ; aucun nouveau rôle n’est créé.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {ROLES.map((role) => (
                <fieldset key={role} className="grid content-start gap-1 text-sm">
                  <legend className="field-label mb-1">{ROLE_LABELS[role]}</legend>
                  {VEILLE_PERMISSIONS.map((p) => (
                    <label key={p.value} className="flex items-start gap-2">
                      <input type="checkbox" name={`perm_${role}`} value={p.value} defaultChecked={settings.rolePermissions[role]?.includes(p.value)} className="mt-1" /> {p.label}
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
          </Card>
          <Card title="Réglages techniques">
            <div className="grid gap-3 text-sm sm:grid-cols-3">
              <label className="grid gap-1">
                <span className="field-label">Durée d’une tranche (secondes)</span>
                <input name="sliceSeconds" type="number" min={20} max={780} defaultValue={t.sliceSeconds} className="field-input" />
              </label>
              <label className="grid gap-1">
                <span className="field-label">Taille de page demandée aux API</span>
                <input name="pageSize" type="number" min={1} max={1000} defaultValue={t.pageSize} className="field-input" />
                <span className="text-xs text-muted">Plafonnée par la limite de chaque API.</span>
              </label>
              <label className="grid gap-1">
                <span className="field-label">Tentatives par tâche</span>
                <input name="jobMaxAttempts" type="number" min={1} max={20} defaultValue={t.jobMaxAttempts} className="field-input" />
              </label>
              <label className="grid gap-1">
                <span className="field-label">Pages lues par site</span>
                <input name="websiteMaxPages" type="number" min={1} max={15} defaultValue={t.websiteMaxPages} className="field-input" />
              </label>
              <label className="grid gap-1 sm:col-span-2">
                <span className="field-label">Contact technique (en-tête User-Agent)</span>
                <input name="userAgentContact" defaultValue={t.userAgentContact} placeholder="URL ou adresse de contact du service" className="field-input" />
              </label>
            </div>
          </Card>
          <Card title="Conformité">
            <div className="grid gap-2 text-sm">
              <label className="flex items-start gap-2">
                <input type="checkbox" name="officersInTransfers" defaultChecked={settings.compliance.officersInTransfers} className="mt-1" />
                Reporter l’identité du dirigeant dans les prospects transférés
              </label>
              <label className="flex items-start gap-2">
                <input type="checkbox" name="officersInExports" defaultChecked={settings.compliance.officersInExports} className="mt-1" />
                Autoriser l’export des dirigeants
              </label>
              <p className="text-xs text-amber-900">
                La licence de réutilisation des données de l’INPI interdit l’usage des données personnelles du RNE à des fins de prospection commerciale. Ne cochez ces cases qu’après validation de votre base légale (RGPD) et
                de la licence des sources utilisées.
              </p>
            </div>
          </Card>
        </ActionForm>
      ) : (
        <p className="mt-6 text-sm text-muted">Les droits par rôle, les réglages techniques et la conformité sont réservés aux administrateurs.</p>
      )}
    </>
  );
}
