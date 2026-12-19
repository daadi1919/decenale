import { CONSENT_STATUSES, CONTACT_STATUSES } from '@/lib/emailing/config';

/** Critères d'une liste dynamique (mêmes filtres que la liste des contacts). */
export function ListCriteria({ criteria }: { criteria: Record<string, unknown> }) {
  const v = (k: string) => (typeof criteria[k] === 'string' ? (criteria[k] as string) : '');
  const cls = 'field-input mt-1 min-h-10 py-2 text-sm';
  return (
    <div className="grid gap-3 md:grid-cols-3">
      <label className="grid text-xs font-semibold text-muted">
        Recherche libre
        <input name="f_q" defaultValue={v('q')} className={cls} />
      </label>
      <label className="grid text-xs font-semibold text-muted">
        Départements (95, 78…)
        <input name="f_department" defaultValue={v('department')} className={cls} />
      </label>
      <label className="grid text-xs font-semibold text-muted">
        Codes postaux (préfixes)
        <input name="f_postalCode" defaultValue={v('postalCode')} className={cls} />
      </label>
      <label className="grid text-xs font-semibold text-muted">
        Codes NAF (préfixes)
        <input name="f_naf" defaultValue={v('naf')} className={cls} />
      </label>
      <label className="grid text-xs font-semibold text-muted">
        Ville
        <input name="f_city" defaultValue={v('city')} className={cls} />
      </label>
      <label className="grid text-xs font-semibold text-muted">
        Tags
        <input name="f_tag" defaultValue={v('tag')} className={cls} />
      </label>
      <label className="grid text-xs font-semibold text-muted">
        Source
        <input name="f_source" defaultValue={v('source')} className={cls} />
      </label>
      <label className="grid text-xs font-semibold text-muted">
        Statut
        <select name="f_status" defaultValue={v('status')} className={cls}>
          <option value="">Tous</option>
          {CONTACT_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
      </label>
      <label className="grid text-xs font-semibold text-muted">
        Consentement
        <select name="f_consent" defaultValue={v('consent')} className={cls}>
          <option value="">Tous</option>
          {CONSENT_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
      </label>
      <label className="grid text-xs font-semibold text-muted">
        Adresse e-mail
        <select name="f_hasEmail" defaultValue={v('hasEmail')} className={cls}>
          <option value="">Indifférent</option>
          <option value="yes">Avec e-mail</option>
          <option value="no">Sans e-mail</option>
        </select>
      </label>
      <label className="grid text-xs font-semibold text-muted">
        Rattachement
        <select name="f_linked" defaultValue={v('linked')} className={cls}>
          <option value="">Indifférent</option>
          <option value="veille">Fiche de veille</option>
          <option value="lead">Demande / client</option>
          <option value="any">L’un ou l’autre</option>
        </select>
      </label>
    </div>
  );
}
