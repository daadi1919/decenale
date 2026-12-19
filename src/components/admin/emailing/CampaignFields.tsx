import { WEEKDAYS } from '@/lib/emailing/config';
import { PROVIDERS } from '@/lib/emailing/providers/registry';
import type { MailCampaign } from '@/lib/db/schema';

const local = (d: Date | null | undefined) => {
  if (!d) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};

/** Champs d'une campagne. `frozen` : campagne lancée (modèle, audience et expéditeur figés). */
export function CampaignFields({
  c,
  templates,
  lists,
  selectedLists,
  defaults,
  frozen = false,
}: {
  c?: MailCampaign;
  templates: { id: string; name: string; status: string; currentVersion: number }[];
  lists: { id: string; name: string; kind: string }[];
  selectedLists: string[];
  defaults: { providerKey: string; fromName: string; fromEmail: string; replyTo: string; dailyLimit: number };
  frozen?: boolean;
}) {
  return (
    <div className="grid gap-5">
      <div className="grid gap-4 md:grid-cols-2">
        <label className="field-label">
          Nom de la campagne
          <input name="name" required defaultValue={c?.name ?? ''} className="field-input" />
        </label>
        <label className="field-label">
          Priorité (-10 à 10, la plus haute part en premier)
          <input name="priority" type="number" min={-10} max={10} defaultValue={c?.priority ?? 0} className="field-input" />
        </label>
        <label className="field-label md:col-span-2">
          Description
          <input name="description" defaultValue={c?.description ?? ''} className="field-input" />
        </label>
      </div>
      <fieldset disabled={frozen} className="grid gap-4 md:grid-cols-2 disabled:opacity-60">
        <legend className="mb-2 text-sm font-bold text-navy">Contenu, audience et expéditeur{frozen && ' (figés depuis le lancement)'}</legend>
        <label className="field-label">
          Modèle d’e-mail
          <select name="templateId" defaultValue={c?.templateId ?? ''} className="field-input">
            <option value="">— Choisir —</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id} disabled={t.status !== 'active'}>
                {t.name} (v{t.currentVersion}){t.status !== 'active' ? ' — inactif' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="field-label">
          Fournisseur d’envoi
          <select name="providerKey" defaultValue={c?.providerKey ?? defaults.providerKey} className="field-input">
            {PROVIDERS.map((p) => (
              <option key={p.key} value={p.key}>{p.label}</option>
            ))}
          </select>
        </label>
        <div className="md:col-span-2">
          <span className="field-label">Listes de contacts (les contacts communs ne reçoivent qu’un e-mail)</span>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {lists.length === 0 && <span className="text-muted">Aucune liste.</span>}
            {lists.map((l) => (
              <label key={l.id} className="flex items-center gap-1.5">
                <input type="checkbox" name="listIds" value={l.id} defaultChecked={selectedLists.includes(l.id)} /> {l.name}
                {l.kind === 'dynamic' && <span className="text-xs text-muted">(dynamique)</span>}
              </label>
            ))}
          </div>
        </div>
        <label className="field-label">
          Nom de l’expéditeur
          <input name="fromName" defaultValue={c?.fromName ?? defaults.fromName} className="field-input" />
        </label>
        <label className="field-label">
          Adresse d’expédition (domaine vérifié)
          <input name="fromEmail" type="email" defaultValue={c?.fromEmail ?? defaults.fromEmail} className="field-input" />
        </label>
        <label className="field-label">
          Adresse de réponse
          <input name="replyTo" type="email" defaultValue={c?.replyTo ?? defaults.replyTo} className="field-input" />
        </label>
        <label className="field-label">
          Date de début (heure de Paris, vide = dès l’activation)
          <input name="startAt" type="datetime-local" defaultValue={local(c?.startAt)} className="field-input" />
        </label>
      </fieldset>
      {frozen && (
        <>
          {/* Champs désactivés non transmis : on renvoie les valeurs figées pour la validation. */}
          <input type="hidden" name="providerKey" value={c?.providerKey} />
          <input type="hidden" name="fromName" value={c?.fromName} />
          <input type="hidden" name="fromEmail" value={c?.fromEmail} />
          <input type="hidden" name="replyTo" value={c?.replyTo} />
        </>
      )}
      <fieldset className="grid gap-4 md:grid-cols-3">
        <legend className="mb-2 text-sm font-bold text-navy">Rythme d’envoi (vide = réglages généraux)</legend>
        <label className="field-label">
          Date de fin (heure de Paris)
          <input name="endAt" type="datetime-local" defaultValue={local(c?.endAt)} className="field-input" />
        </label>
        <label className="field-label">
          Limite quotidienne propre (≤ {defaults.dailyLimit})
          <input name="dailyLimit" type="number" min={1} max={defaults.dailyLimit} defaultValue={c?.dailyLimit ?? ''} className="field-input" />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="field-label">
            De
            <input name="windowStart" type="time" defaultValue={c?.windowStart ?? ''} className="field-input" />
          </label>
          <label className="field-label">
            À
            <input name="windowEnd" type="time" defaultValue={c?.windowEnd ?? ''} className="field-input" />
          </label>
        </div>
        <div className="md:col-span-3">
          <span className="field-label">Jours d’envoi (aucun coché = jours généraux)</span>
          <div className="mt-1 flex flex-wrap gap-3 text-sm">
            {WEEKDAYS.map((d) => (
              <label key={d.value} className="flex items-center gap-1.5">
                <input type="checkbox" name="sendDays" value={d.value} defaultChecked={c?.sendDays.includes(d.value)} /> {d.label}
              </label>
            ))}
          </div>
        </div>
      </fieldset>
    </div>
  );
}
