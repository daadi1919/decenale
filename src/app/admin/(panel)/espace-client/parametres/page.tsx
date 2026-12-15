import { redirect } from 'next/navigation';
import { asc } from 'drizzle-orm';
import { db } from '@/lib/db';
import { claimClientStatuses } from '@/lib/db/schema';
import { requireEc, getEcSettings } from '@/lib/espace-client/server';
import { EC_PERMISSIONS, FILE_FORMATS, PLATFORM_MAX_UPLOAD_MB } from '@/lib/espace-client/config';
import { ROLE_LABELS } from '@/lib/auth/permissions';
import { saveEcSettingsAction } from '@/lib/espace-client/actions/admin-settings';
import { deleteClientStatus, saveClientStatus } from '@/lib/espace-client/actions/admin-partners';
import { storageDriver } from '@/lib/espace-client/storage';
import { ActionForm } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Card, PageHeader } from '@/components/admin/ui';

export const metadata = { title: 'Paramètres — Espace client' };

export default async function EcSettingsPage() {
  const user = await requireEc('ec:read');
  if (user.role !== 'admin') redirect('/admin/espace-client');
  const [s, statuses] = await Promise.all([getEcSettings(), db.select().from(claimClientStatuses).orderBy(asc(claimClientStatuses.position))]);
  const driver = storageDriver();
  return (
    <>
      <PageHeader title="Paramètres de l’espace client" description="Réservés aux administrateurs." />
      <ActionForm action={saveEcSettingsAction} submitLabel="Enregistrer les paramètres">
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Droits du personnel">
            <p className="mb-3 text-sm text-muted">Les administrateurs ont tous les droits. Aucun droit n’est attribué par défaut aux autres rôles.</p>
            {(['editor', 'sales'] as const).map((role) => (
              <fieldset key={role} className="mb-4">
                <legend className="mb-1 font-bold">{ROLE_LABELS[role]}</legend>
                {EC_PERMISSIONS.map((p) => (
                  <label key={p.value} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name={`perm_${role}`} value={p.value} defaultChecked={s.rolePermissions[role]?.includes(p.value)} /> {p.label}
                  </label>
                ))}
              </fieldset>
            ))}
          </Card>
          <div className="space-y-6">
            <Card title="Comptes clients">
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="selfSignup" defaultChecked={s.selfSignup} className="mt-1" />
                Autoriser l’inscription libre depuis le site (sinon, seuls les comptes créés par le cabinet existent)
              </label>
            </Card>
            <Card title="Validation de la déclaration">
              <label className="block">
                <span className="field-label">Texte de la case à cocher avant validation</span>
                <textarea name="validationText" rows={4} defaultValue={s.validationText} className="field-input" />
              </label>
              <p className="mt-1 text-xs text-muted">Sans texte, une formule neutre est affichée. La validation est horodatée et figée.</p>
            </Card>
          </div>
          <Card title="Fichiers envoyés par les clients">
            <p className="mb-2 text-sm text-muted">Aucun envoi n’est possible tant qu’aucun format n’est coché. Le contenu réel de chaque fichier est vérifié.</p>
            <div className="mb-3 grid grid-cols-2 gap-1 text-sm">
              {FILE_FORMATS.map((f) => (
                <label key={f.mime} className="flex items-center gap-2">
                  <input type="checkbox" name="allowedTypes" value={f.mime} defaultChecked={s.uploads.allowedTypes.includes(f.mime)} /> {f.label}
                </label>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="field-label">Taille maximale par fichier (Mo, ≤ {PLATFORM_MAX_UPLOAD_MB})</span>
                <input name="maxSizeMb" type="number" step="0.1" min={0.1} max={PLATFORM_MAX_UPLOAD_MB} defaultValue={s.uploads.maxSizeMb} className="field-input" />
              </label>
              <label className="block">
                <span className="field-label">Fichiers maximum par question</span>
                <input name="maxFilesPerQuestion" type="number" min={1} max={50} defaultValue={s.uploads.maxFilesPerQuestion} className="field-input" />
              </label>
            </div>
            <p className="mt-2 text-xs text-muted">
              Stockage actuel : {driver === 'blob-private' ? 'Vercel Blob privé (facturé à l’usage par Vercel)' : 'base de données (sans service supplémentaire ; adapté à de faibles volumes)'}.
            </p>
          </Card>
          <Card title="Traitement technique">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block">
                <span className="field-label">Tranche de traitement (s)</span>
                <input name="sliceSeconds" type="number" min={20} max={780} defaultValue={s.technical.sliceSeconds} className="field-input" />
              </label>
              <label className="block">
                <span className="field-label">Tentatives par tâche</span>
                <input name="jobMaxAttempts" type="number" min={1} max={20} defaultValue={s.technical.jobMaxAttempts} className="field-input" />
              </label>
              <label className="block">
                <span className="field-label">Délai d’appel API (s)</span>
                <input name="httpTimeoutSeconds" type="number" min={5} max={120} defaultValue={s.technical.httpTimeoutSeconds} className="field-input" />
              </label>
            </div>
          </Card>
          <Card title="Comptes créés à la finalisation d’un contrat">
            <label className="block max-w-xs">
              <span className="field-label">Validité du mot de passe temporaire (heures)</span>
              <input name="tempPasswordHours" type="number" min={1} max={720} defaultValue={s.account.tempPasswordHours} className="field-input" />
            </label>
            <p className="mt-2 text-xs text-muted">Passé ce délai, le client utilise « Mot de passe oublié » ou le cabinet réinitialise son accès.</p>
          </Card>
        </div>
      </ActionForm>

      <Card title="Statuts présentés aux clients" className="mt-6">
        <p className="mb-3 text-sm text-muted">Aucun statut n’est prédéfini. Ils sont attribués par le cabinet ou par correspondance avec les statuts des partenaires.</p>
        <ul className="mb-4 space-y-2">
          {statuses.map((st) => (
            <li key={st.id} className="rounded-xl border border-line p-3">
              <ActionForm action={saveClientStatus} submitLabel="Enregistrer" inlineSubmit className="grid items-end gap-2 sm:grid-cols-6">
                <input type="hidden" name="id" value={st.id} />
                <input name="label" defaultValue={st.label} required className="field-input sm:col-span-2" aria-label="Libellé" />
                <input name="description" defaultValue={st.description ?? ''} placeholder="Description" className="field-input sm:col-span-2" aria-label="Description" />
                <input name="position" type="number" defaultValue={st.position} className="field-input" aria-label="Ordre" />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="isClosed" defaultChecked={st.isClosed} /> Clôture
                </label>
              </ActionForm>
              <RunButton action={deleteClientStatus.bind(null, st.id)} className="mt-1 text-xs text-err underline">Supprimer</RunButton>
            </li>
          ))}
        </ul>
        <ActionForm action={saveClientStatus} submitLabel="Ajouter" inlineSubmit resetOnSuccess className="grid items-end gap-2 sm:grid-cols-6">
          <input name="label" required placeholder="Libellé" className="field-input sm:col-span-2" aria-label="Libellé" />
          <input name="description" placeholder="Description" className="field-input sm:col-span-2" aria-label="Description" />
          <input name="position" type="number" defaultValue={statuses.length} className="field-input" aria-label="Ordre" />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="isClosed" /> Clôture
          </label>
        </ActionForm>
      </Card>
    </>
  );
}
