import { CONSENT_STATUSES, CONTACT_STATUSES } from '@/lib/emailing/config';
import type { MailContact, MailCustomField } from '@/lib/db/schema';

const F = ({ name, label, value, type = 'text', wide = false }: { name: string; label: string; value?: string | null; type?: string; wide?: boolean }) => (
  <label className={`field-label ${wide ? 'md:col-span-2' : ''}`}>
    {label}
    <input name={name} type={type} defaultValue={value ?? ''} className="field-input" />
  </label>
);

/** Champs de la fiche contact (création et modification). */
export function ContactFields({ c, custom, lists, memberOf }: { c?: MailContact; custom: MailCustomField[]; lists: { id: string; name: string; kind: string }[]; memberOf: string[] }) {
  return (
    <div className="grid gap-6">
      <fieldset className="grid gap-4 md:grid-cols-3">
        <legend className="mb-2 text-sm font-bold text-navy">Identité</legend>
        <label className="field-label">
          Civilité
          <select name="civility" defaultValue={c?.civility ?? ''} className="field-input">
            <option value="">—</option>
            <option>M.</option>
            <option>Mme</option>
          </select>
        </label>
        <F name="lastName" label="Nom" value={c?.lastName} />
        <F name="firstName" label="Prénom" value={c?.firstName} />
        <F name="jobTitle" label="Fonction" value={c?.jobTitle} />
        <F name="email" label="Adresse e-mail (indispensable pour une campagne)" type="email" value={c?.email} wide />
        <F name="phone" label="Téléphone" value={c?.phone} />
      </fieldset>
      <fieldset className="grid gap-4 md:grid-cols-3">
        <legend className="mb-2 text-sm font-bold text-navy">Entreprise</legend>
        <F name="companyName" label="Raison sociale" value={c?.companyName} />
        <F name="commercialName" label="Nom commercial" value={c?.commercialName} />
        <F name="website" label="Site internet" value={c?.website} />
        <F name="siren" label="SIREN" value={c?.siren} />
        <F name="siret" label="SIRET" value={c?.siret} />
        <F name="nafCode" label="Code NAF" value={c?.nafCode} />
        <F name="activity" label="Activité" value={c?.activity} wide />
        <F name="address" label="Adresse" value={c?.address} wide />
        <F name="postalCode" label="Code postal" value={c?.postalCode} />
        <F name="city" label="Ville" value={c?.city} />
        <F name="department" label="Département (déduit du code postal si vide)" value={c?.department} />
      </fieldset>
      <fieldset className="grid gap-4 md:grid-cols-3">
        <legend className="mb-2 text-sm font-bold text-navy">Origine et consentement</legend>
        <F name="source" label="Source" value={c?.source} />
        <F name="collectedAt" label="Date de collecte" type="date" value={c?.collectedAt} />
        <label className="field-label">
          Base d’envoi
          <select name="consentStatus" defaultValue={c?.consentStatus ?? 'unknown'} className="field-input">
            {CONSENT_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className="field-label md:col-span-2">
          Justificatif du consentement (formulaire, date, canal…)
          <input name="consentProof" defaultValue={c?.consentProof ?? ''} className="field-input" />
        </label>
        <label className="field-label">
          Statut
          <select name="status" defaultValue={c?.status ?? 'active'} className="field-input">
            {CONTACT_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <p className="text-xs text-muted md:col-span-3">Resend n’autorise que les destinataires ayant donné leur accord explicite : seuls les contacts « Consentement explicite » avec justificatif reçoivent les campagnes envoyées par Resend.</p>
      </fieldset>
      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-2 text-sm font-bold text-navy">Organisation</legend>
        <F name="tags" label="Tags (séparés par des virgules)" value={c?.tags.join(', ')} />
        <label className="field-label md:row-span-2">
          Notes
          <textarea name="notes" defaultValue={c?.notes ?? ''} className="field-input min-h-28" />
        </label>
        <div>
          <span className="field-label">Listes manuelles</span>
          <input type="hidden" name="listsSubmitted" value="1" />
          <div className="mt-1 flex max-h-40 flex-wrap gap-x-4 gap-y-1 overflow-y-auto text-sm">
            {lists.filter((l) => l.kind === 'manual').length === 0 && <span className="text-muted">Aucune liste manuelle.</span>}
            {lists
              .filter((l) => l.kind === 'manual')
              .map((l) => (
                <label key={l.id} className="flex items-center gap-1.5">
                  <input type="checkbox" name="listIds" value={l.id} defaultChecked={memberOf.includes(l.id)} /> {l.name}
                </label>
              ))}
          </div>
        </div>
      </fieldset>
      {custom.length > 0 && (
        <fieldset className="grid gap-4 md:grid-cols-3">
          <legend className="mb-2 text-sm font-bold text-navy">Champs personnalisés</legend>
          {custom
            .filter((f) => f.active)
            .map((f) => (
              <F key={f.id} name={`cf_${f.key}`} label={`${f.label} ({{${f.key}}})`} type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'url' ? 'url' : 'text'} value={c?.customFields[f.key]} />
            ))}
        </fieldset>
      )}
    </div>
  );
}
