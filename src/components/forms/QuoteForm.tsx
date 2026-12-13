'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { captureStepIndex, type FormField, type PublicFormDefinition } from '@/lib/forms/types';
import { flattenErrors, isFieldRequired, stepSchema } from '@/lib/forms/validation';
import { formatSiren, isValidSirenOrSiret, onlyDigits } from '@/lib/forms/siren';

type Values = Record<string, unknown>;
type LookupMode = 'idle' | 'loading' | 'found' | 'manual';

/** Champs « fiche entreprise » masqués tant que la recherche SIREN n'a pas abouti. */
const COMPANY_AUTOFILL = new Set(['companyName', 'legalForm', 'address', 'postalCode', 'city', 'creationDate']);

const AUTOCOMPLETE: Record<string, string> = {
  firstName: 'given-name',
  lastName: 'family-name',
  email: 'email',
  phone: 'tel',
  companyName: 'organization',
  postalCode: 'postal-code',
};

interface CompanyResult {
  name: string;
  legalForm: string;
  address: string;
  postalCode: string;
  city: string;
  creationDate: string;
  active: boolean;
  trade: string;
  directorFirstName: string;
  directorLastName: string;
}

export interface QuoteFormProps {
  form: PublicFormDefinition;
  trades: string[];
  products: string[];
  lookupEnabled: boolean;
  lookupNotice?: ReactNode;
  notice?: ReactNode;
  /** Identifiant DOM (cible des boutons « Faire mon devis »). */
  anchorId?: string;
  className?: string;
}

const isEmpty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);

export function QuoteForm({ form, trades, products, lookupEnabled, lookupNotice, notice, anchorId, className = '' }: QuoteFormProps) {
  const uid = useId();
  const ctx = useMemo(() => ({ trades, products }), [trades, products]);
  const capture = captureStepIndex(form.steps);

  const [stepIndex, setStepIndex] = useState(0);
  const [values, setValues] = useState<Values>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [reference, setReference] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [lookup, setLookup] = useState<{ mode: LookupMode; message: string; company?: CompanyResult }>({ mode: 'idle', message: '' });

  const startedAt = useRef<number>(0);
  const honeypot = useRef<HTMLInputElement>(null);
  const legendRef = useRef<HTMLLegendElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const userMoved = useRef(false);
  const autofilled = useRef<string[]>([]);
  const lookupSeq = useRef(0);
  const lookupTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const step = form.steps[stepIndex]!;
  const allFields = useMemo(() => form.steps.flatMap((s) => s.fields), [form.steps]);
  const sirenField = step.fields.find((f) => f.type === 'siren');
  const lookupActive = lookupEnabled && Boolean(sirenField);
  const hideCompany = lookupActive && lookup.mode !== 'manual';

  useEffect(() => {
    startedAt.current = Date.now();
  }, []);

  const setValue = useCallback((key: string, v: unknown) => {
    setValues((prev) => ({ ...prev, [key]: v }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  // Pré-sélection du métier : paramètre d'URL ?metier= ou événement des boutons de la page.
  const prefillTrade = useCallback(
    (trade?: string) => {
      const field = form.steps[0]?.fields.find((f) => f.type === 'trade');
      if (!field) return;
      if (trade && trades.includes(trade)) setValue(field.key, trade);
    },
    [form.steps, trades, setValue],
  );

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get('metier');
    if (p) prefillTrade(p);
    const onPrefill = (e: Event) => {
      const detail = (e as CustomEvent<{ trade?: string; formKey?: string }>).detail ?? {};
      if (detail.formKey && detail.formKey !== form.key) return;
      if (done) return;
      userMoved.current = true;
      if (stepIndex > capture) return;
      setStepIndex(0);
      prefillTrade(detail.trade);
      rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTimeout(() => rootRef.current?.querySelector<HTMLInputElement>('input:not([type=hidden]),select')?.focus({ preventScroll: true }), 350);
    };
    window.addEventListener('md:prefill', onPrefill);
    return () => window.removeEventListener('md:prefill', onPrefill);
  }, [prefillTrade, form.key, done, stepIndex, capture]);

  useEffect(() => {
    if (userMoved.current) legendRef.current?.focus();
  }, [stepIndex, done]);

  /* ───────── Recherche d'entreprise ───────── */

  const clearAutofill = () => {
    if (!autofilled.current.length) return;
    setValues((prev) => {
      const next = { ...prev };
      for (const k of autofilled.current) delete next[k];
      return next;
    });
    autofilled.current = [];
  };

  const applyCompany = (c: CompanyResult) => {
    const source: Record<string, string> = {
      companyName: c.name,
      legalForm: c.legalForm,
      address: c.address,
      postalCode: c.postalCode,
      city: c.city,
      creationDate: c.creationDate,
      trade: c.trade,
      directorFirstName: c.directorFirstName,
      directorLastName: c.directorLastName,
    };
    const filled: string[] = [];
    setValues((prev) => {
      const next = { ...prev };
      for (const f of allFields) {
        if (!f.autofill) continue;
        let v = source[f.autofill];
        if (!v) continue;
        if (f.type === 'select' && f.options?.length && !f.options.includes(v)) v = f.options.includes('Autre') ? 'Autre' : '';
        if (f.type === 'trade' && !trades.includes(v)) continue;
        if (v && isEmpty(next[f.key])) {
          next[f.key] = v;
          filled.push(f.key);
        }
      }
      return next;
    });
    autofilled.current = filled;
  };

  const runLookup = async (digits: string) => {
    const seq = ++lookupSeq.current;
    setLookup({ mode: 'loading', message: '' });
    try {
      const res = await fetch(`/api/company-lookup?q=${digits}`, { headers: { accept: 'application/json' } });
      const json = (await res.json()) as { found?: boolean; company?: CompanyResult; error?: string };
      if (seq !== lookupSeq.current) return;
      if (!res.ok) return setLookup({ mode: 'manual', message: 'Recherche indisponible. Saisissez les informations.' });
      if (!json.found || !json.company)
        return setLookup({ mode: 'manual', message: 'Aucune entreprise trouvée. Vérifiez le numéro ou saisissez les informations.' });
      if (!json.company.active)
        return setLookup({ mode: 'manual', message: 'Cette entreprise est indiquée comme fermée. Vérifiez le numéro.' });
      applyCompany(json.company);
      const incomplete = !json.company.name || !json.company.postalCode;
      setLookup(
        incomplete
          ? { mode: 'manual', message: 'Certaines informations ne sont pas publiques. Complétez-les.' }
          : { mode: 'found', message: 'Entreprise trouvée. Vérifiez, puis continuez.', company: json.company },
      );
    } catch {
      if (seq === lookupSeq.current) setLookup({ mode: 'manual', message: 'Recherche indisponible. Saisissez les informations.' });
    }
  };

  const onSirenInput = (field: FormField, raw: string) => {
    const digits = onlyDigits(raw).slice(0, 14);
    setValue(field.key, formatSiren(digits));
    if (!lookupActive) return;
    clearTimeout(lookupTimer.current);
    lookupSeq.current++;
    clearAutofill();
    setLookup({ mode: 'idle', message: '' });
    if ((digits.length === 9 || digits.length === 14) && isValidSirenOrSiret(digits)) {
      lookupTimer.current = setTimeout(() => runLookup(digits), 400);
    } else if (digits.length === 9 || digits.length === 14) {
      setErrors((e) => ({ ...e, [field.key]: 'Ce numéro semble incorrect. Vérifiez-le.' }));
    }
  };

  const noNumber = (field: FormField) => {
    lookupSeq.current++;
    clearTimeout(lookupTimer.current);
    clearAutofill();
    setValue(field.key, '');
    setLookup({ mode: 'manual', message: '' });
    setTimeout(() => rootRef.current?.querySelector<HTMLInputElement>(`[data-key="companyName"]`)?.focus(), 50);
  };

  /* ───────── Navigation et envoi ───────── */

  const stepValues = (from: number, to: number) => {
    const keys = form.steps.slice(from, to + 1).flatMap((s) => s.fields.map((f) => f.key));
    return Object.fromEntries(keys.map((k) => [k, values[k]]));
  };

  const focusFirstError = (errs: Record<string, string>) => {
    const first = Object.keys(errs)[0];
    if (!first) return;
    setTimeout(() => rootRef.current?.querySelector<HTMLElement>(`[data-key="${first}"]`)?.focus(), 30);
  };

  const validateCurrent = (): boolean => {
    if (lookupActive && sirenField && lookup.mode === 'idle' && !onlyDigits(String(values[sirenField.key] ?? ''))) {
      const errs = { [sirenField.key]: 'Tapez votre numéro, ou choisissez « Entreprise en création ou pas de numéro ».' };
      setErrors(errs);
      focusFirstError(errs);
      return false;
    }
    if (lookupActive && lookup.mode === 'loading') {
      setBanner('Recherche en cours, un instant…');
      return false;
    }
    const parsed = stepSchema(step, ctx).safeParse(stepValues(stepIndex, stepIndex));
    if (parsed.success) return true;
    const errs = flattenErrors(parsed.error);
    const hiddenError = step.fields.some((f) => errs[f.key] && f.autofill && COMPANY_AUTOFILL.has(f.autofill));
    if (hiddenError && hideCompany) setLookup((l) => ({ ...l, mode: 'manual' }));
    setErrors(errs);
    focusFirstError(errs);
    return false;
  };

  const goTo = (i: number) => {
    userMoved.current = true;
    setBanner(null);
    setStepIndex(i);
    if (rootRef.current && rootRef.current.getBoundingClientRect().top < 0) rootRef.current.scrollIntoView({ block: 'start' });
  };

  const post = async (url: string, body: unknown) => {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      fieldErrors?: Record<string, string>;
      reference?: string | null;
      complementToken?: string | null;
    };
    return { res, json };
  };

  const finish = () => {
    userMoved.current = true;
    setDone(true);
  };

  const submitCapture = async () => {
    setSending(true);
    setBanner(null);
    try {
      const params = new URLSearchParams(window.location.search);
      const utm = Object.fromEntries([...params.entries()].filter(([k]) => k.startsWith('utm_')).slice(0, 6));
      const { res, json } = await post(`/api/forms/${encodeURIComponent(form.key)}`, {
        values: stepValues(0, capture),
        meta: { startedAt: startedAt.current, website: honeypot.current?.value ?? '', page: window.location.pathname, utm },
      });
      if (res.status === 422 && json.fieldErrors) {
        setErrors(json.fieldErrors);
        const firstKey = Object.keys(json.fieldErrors)[0];
        const idx = form.steps.findIndex((s) => s.fields.some((f) => f.key === firstKey));
        if (idx >= 0 && idx !== stepIndex) goTo(idx);
        if (form.steps[idx]?.fields.some((f) => f.key === firstKey && f.autofill && COMPANY_AUTOFILL.has(f.autofill)))
          setLookup((l) => ({ ...l, mode: 'manual' }));
        setBanner(json.error ?? 'Certains champs sont à corriger.');
        focusFirstError(json.fieldErrors);
        return;
      }
      if (!res.ok) {
        setBanner(json.error ?? 'Envoi impossible pour le moment. Réessayez dans un instant.');
        return;
      }
      setReference(json.reference ?? null);
      if (json.complementToken && capture < form.steps.length - 1) {
        setToken(json.complementToken);
        goTo(capture + 1);
      } else {
        finish();
      }
    } catch {
      setBanner('Connexion impossible. Vérifiez votre réseau et réessayez.');
    } finally {
      setSending(false);
    }
  };

  const submitComplement = async () => {
    if (!token) return finish();
    setSending(true);
    setBanner(null);
    try {
      const { res, json } = await post(`/api/forms/${encodeURIComponent(form.key)}/complement`, {
        token,
        values: stepValues(capture + 1, form.steps.length - 1),
      });
      if (res.status === 422 && json.fieldErrors) {
        setErrors(json.fieldErrors);
        setBanner(json.error ?? 'Certains champs sont à corriger.');
        focusFirstError(json.fieldErrors);
        return;
      }
      if (!res.ok && res.status !== 410) {
        setBanner(json.error ?? 'Enregistrement impossible. Votre demande initiale est bien enregistrée.');
        return;
      }
      finish();
    } catch {
      setBanner('Connexion impossible. Votre demande initiale est bien enregistrée.');
    } finally {
      setSending(false);
    }
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    if (!validateCurrent()) return;
    if (stepIndex < capture) return goTo(stepIndex + 1);
    if (stepIndex === capture) return submitCapture();
    if (stepIndex < form.steps.length - 1) return goTo(stepIndex + 1);
    return submitComplement();
  };

  /* ───────── Rendu ───────── */

  if (done) {
    const show = (k: string) => {
      const v = values[k];
      return Array.isArray(v) ? v.join(', ') : v ? String(v) : '';
    };
    const byMap = (m: string) => allFields.find((f) => f.mapTo === m)?.key;
    const recap = [
      ['Entreprise', show(byMap('companyName') ?? '')],
      ['Métier', show(byMap('primaryTrade') ?? '')],
      ['Contact', [show(byMap('firstName') ?? ''), show(byMap('lastName') ?? '')].filter(Boolean).join(' ')],
      ['Téléphone', show(byMap('phone') ?? '')],
      ['E-mail', show(byMap('email') ?? '')],
      ['Contrat', show(byMap('productInterest') ?? '')],
    ].filter(([, v]) => v);
    return (
      <div ref={rootRef} id={anchorId} className={`scroll-mt-24 text-center ${className}`} role="status">
        <span aria-hidden="true" className="mx-auto mb-4 grid size-14 place-items-center rounded-full bg-(--s-ok) text-white">
          <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
        <h2 ref={legendRef as unknown as React.Ref<HTMLHeadingElement>} tabIndex={-1} className="text-[1.6rem] leading-tight font-extrabold outline-none">
          {form.successTitle}
        </h2>
        {form.successMessage && <p className="mx-auto mt-2 max-w-[44ch] text-(--s-muted)">{form.successMessage}</p>}
        {reference && (
          <p className="mt-4 text-[0.95rem]">
            Votre référence : <strong className="font-bold tracking-wide text-(--s-ink) tabular-nums">{reference}</strong>
          </p>
        )}
        {recap.length > 0 && (
          <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 rounded-md border border-(--s-line) bg-(--s-stone-2) p-4 text-left text-[0.95rem]">
            {recap.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-(--s-muted)">{k}</dt>
                <dd className="font-semibold break-words">{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    );
  }

  const isComplement = stepIndex > capture;
  const visibleSteps = form.steps.length > 1;
  const buttonLabel = stepIndex < capture ? 'Continuer' : stepIndex === capture ? form.submitLabel : stepIndex < form.steps.length - 1 ? 'Continuer' : 'Terminer';

  return (
    <div ref={rootRef} id={anchorId} className={`scroll-mt-24 ${className}`}>
      <form onSubmit={onSubmit} noValidate aria-busy={sending}>
        {visibleSteps && (
          <ol className="mb-6 grid list-none gap-1.5 p-0 text-[0.85rem] text-(--s-muted)" style={{ gridTemplateColumns: `repeat(${form.steps.length}, minmax(0,1fr))` }}>
            {form.steps.map((s, i) => (
              <li
                key={s.id}
                aria-current={i === stepIndex ? 'step' : undefined}
                className={`border-t-4 pt-2 ${i < stepIndex ? 'border-(--s-ink) text-(--s-ink)' : i === stepIndex ? 'border-(--s-signal) font-bold text-(--s-ink)' : 'border-(--s-line)'}`}
              >
                <span className="sr-only">Étape {i + 1} sur {form.steps.length} : </span>
                {s.title}
              </li>
            ))}
          </ol>
        )}

        {/* Pot de miel : invisible pour les humains, rempli par les robots. */}
        <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
          <label>
            Site web
            <input ref={honeypot} type="text" name="website" tabIndex={-1} autoComplete="off" />
          </label>
        </div>

        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend ref={legendRef} tabIndex={-1} className="mb-1 p-0 text-[1.45rem] leading-tight font-extrabold text-(--s-ink) outline-none">
            {step.legend}
          </legend>
          {step.intro && (
            <p className={isComplement ? 'mt-3 border-l-4 border-(--s-ok) bg-(--s-stone-2) px-4 py-3 font-semibold text-(--s-ink)' : 'mt-1 text-(--s-muted)'}>{step.intro}</p>
          )}

          <div className="grid grid-cols-2 gap-x-4">
            {step.fields.map((f) => {
              if (hideCompany && f.autofill && COMPANY_AUTOFILL.has(f.autofill)) return null;
              return (
                <div key={f.key} className={f.width === 'half' ? 'col-span-2 sm:col-span-1' : 'col-span-2'}>
                  <Field
                    field={f}
                    uid={uid}
                    value={values[f.key]}
                    error={errors[f.key]}
                    trades={trades}
                    products={products}
                    onChange={(v) => setValue(f.key, v)}
                    onSiren={(raw) => onSirenInput(f, raw)}
                    lookupMode={f.type === 'siren' && lookupActive ? lookup.mode : undefined}
                  />
                  {f.type === 'siren' && lookupActive && (
                    <>
                      {lookup.message && (
                        <p role="status" className={`mt-2.5 text-[0.95rem] ${lookup.mode === 'found' ? 'font-semibold text-(--s-ok)' : 'text-(--s-muted)'}`}>
                          {lookup.message}
                        </p>
                      )}
                      {lookup.mode === 'found' && (
                        <div className="mt-3.5 rounded-md border border-(--s-line) border-l-4 border-l-(--s-ink) bg-(--s-stone-2) px-4 py-3.5">
                          <b className="block text-[1.05rem] text-(--s-ink)">
                            {[values.companyName, values.legalForm].filter(Boolean).map(String).join(', ') || lookup.company?.name}
                          </b>
                          <div className="mb-1.5 text-[0.95rem] text-(--s-muted)">
                            {[lookup.company?.address, lookup.company?.creationDate && `Créée le ${lookup.company.creationDate.split('-').reverse().join('/')}`]
                              .filter(Boolean)
                              .join('. ')}
                          </div>
                          <button type="button" className="s-link min-h-11" onClick={() => setLookup((l) => ({ ...l, mode: 'manual' }))}>
                            Modifier
                          </button>
                        </div>
                      )}
                      {f.allowNone && lookup.mode !== 'manual' && (
                        <p className="mt-2 text-[0.95rem]">
                          <button type="button" className="s-link min-h-11 text-left" onClick={() => noNumber(f)}>
                            Entreprise en création ou pas de numéro
                          </button>
                        </p>
                      )}
                      {lookupNotice && <div className="mt-1">{lookupNotice}</div>}
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {banner && (
            <p role="alert" className="mt-4 rounded-md border border-(--s-err) bg-[#fdf1f0] px-4 py-3 text-[0.95rem] font-semibold text-(--s-err)">
              {banner}
            </p>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            {stepIndex > 0 && stepIndex <= capture && (
              <button type="button" className="s-btn s-btn--ghost" onClick={() => goTo(stepIndex - 1)}>
                Retour
              </button>
            )}
            <button type="submit" className="s-btn s-btn--primary flex-1" disabled={sending}>
              {sending && <span aria-hidden="true" className="s-spinner size-4" />}
              {sending ? 'Envoi en cours' : buttonLabel}
            </button>
          </div>
          {isComplement && (
            <p className="mt-3 text-center text-[0.95rem]">
              <button type="button" className="s-link min-h-11" onClick={finish}>
                Passer cette étape
              </button>
            </p>
          )}
          {stepIndex === capture && notice && <div className="mt-4">{notice}</div>}
        </fieldset>
      </form>
    </div>
  );
}

/* ───────── Champ ───────── */

function Field({
  field: f,
  uid,
  value,
  error,
  trades,
  products,
  onChange,
  onSiren,
  lookupMode,
}: {
  field: FormField;
  uid: string;
  value: unknown;
  error?: string;
  trades: string[];
  products: string[];
  onChange: (v: unknown) => void;
  onSiren: (raw: string) => void;
  lookupMode?: LookupMode;
}) {
  const id = `${uid}-${f.key}`;
  const errId = `${id}-err`;
  const helpId = `${id}-help`;
  const describedBy = [error ? errId : '', f.help ? helpId : ''].filter(Boolean).join(' ') || undefined;
  const required = isFieldRequired(f);
  const common = {
    id,
    'data-key': f.key,
    'aria-invalid': error ? (true as const) : undefined,
    'aria-describedby': describedBy,
    'aria-required': required || undefined,
  };
  const str = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const label = (
    <>
      {f.label}
      {!required && f.type !== 'consent' && <span className="font-normal text-(--s-muted)"> (facultatif)</span>}
    </>
  );
  const help = f.help ? (
    <span id={helpId} className="mt-1.5 block text-[0.875rem] text-(--s-muted)">
      {f.help}
    </span>
  ) : null;
  const err = error ? (
    <span id={errId} className="s-error">
      {error}
    </span>
  ) : null;

  if (f.type === 'consent') {
    return (
      <div className="mt-4">
        <label className="flex cursor-pointer items-start gap-3 text-[0.9rem] leading-snug text-(--s-ink-2)">
          <input
            {...common}
            type="checkbox"
            checked={value === true}
            onChange={(e) => onChange(e.target.checked ? true : undefined)}
            className="mt-0.5 size-5 flex-none accent-[#1f2a30]"
          />
          <span>{f.label}</span>
        </label>
        {err}
      </div>
    );
  }

  if (f.type === 'radio') {
    const opts = f.options ?? [];
    return (
      <div className="mt-4">
        <span className="s-label" id={`${id}-label`}>
          {label}
        </span>
        <div role="radiogroup" aria-labelledby={`${id}-label`} aria-describedby={describedBy} className="grid auto-cols-fr grid-flow-col gap-0 overflow-hidden rounded-md border-[1.5px] border-(--s-line-strong)">
          {opts.map((o, i) => (
            <label key={o} className="cursor-pointer border-l border-(--s-line) text-center font-semibold first:border-l-0">
              <input
                type="radio"
                name={id}
                value={o}
                checked={value === o}
                onChange={() => onChange(o)}
                data-key={i === 0 ? f.key : undefined}
                className="peer sr-only"
              />
              <span className="flex min-h-12 items-center justify-center px-2 py-2 leading-tight text-(--s-ink-2) hover:bg-(--s-stone-2) peer-checked:bg-(--s-ink) peer-checked:text-white peer-focus-visible:outline-3 peer-focus-visible:-outline-offset-4 peer-focus-visible:outline-(--s-signal)">
                {o}
              </span>
            </label>
          ))}
        </div>
        {help}
        {err}
      </div>
    );
  }

  if (f.type === 'multiselect' || f.type === 'trades') {
    const opts = f.type === 'trades' ? [...trades, ...(f.options ?? [])] : (f.options ?? []);
    const selected = Array.isArray(value) ? (value as string[]) : [];
    return (
      <fieldset className="mt-4 min-w-0 border-0 p-0" aria-describedby={describedBy}>
        <legend className="s-label p-0">{label}</legend>
        {help}
        <div className="mt-1.5 flex flex-wrap gap-2">
          {opts.map((o, i) => (
            <label key={o} className="cursor-pointer">
              <input
                type="checkbox"
                className="peer sr-only"
                checked={selected.includes(o)}
                data-key={i === 0 ? f.key : undefined}
                onChange={(e) => onChange(e.target.checked ? [...selected, o] : selected.filter((x) => x !== o))}
              />
              <span className="inline-flex min-h-11 items-center gap-1.5 rounded-md border-[1.5px] border-(--s-line-strong) bg-white px-3.5 py-1.5 text-[0.95rem] font-semibold text-(--s-ink) hover:border-(--s-ink) peer-checked:border-(--s-ink) peer-checked:bg-(--s-ink) peer-checked:text-white peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-(--s-signal)">
                {o}
              </span>
            </label>
          ))}
        </div>
        {err}
      </fieldset>
    );
  }

  const control = (() => {
    switch (f.type) {
      case 'siren':
        return (
          <div className="relative">
            <input
              {...common}
              inputMode="numeric"
              autoComplete="off"
              maxLength={17}
              placeholder={f.placeholder}
              value={str}
              onChange={(e) => onSiren(e.target.value)}
              className="s-input min-h-16 pr-14 text-[1.45rem] font-semibold tracking-[0.06em] tabular-nums"
            />
            {lookupMode === 'loading' && (
              <span aria-hidden="true" className="s-spinner absolute top-1/2 right-[18px] -mt-3 size-6" />
            )}
            {lookupMode === 'found' && (
              <span aria-hidden="true" className="absolute top-1/2 right-[18px] -mt-3 grid size-6 place-items-center rounded-full bg-(--s-ok) text-white">
                <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M3 8.5l3 3 7-7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            )}
          </div>
        );
      case 'select':
      case 'trade':
      case 'product': {
        const opts = f.type === 'trade' ? [...trades, ...(f.options ?? [])] : f.type === 'product' ? [...products, ...(f.options ?? [])] : (f.options ?? []);
        return (
          <select {...common} value={str} onChange={(e) => onChange(e.target.value)} className="s-input">
            <option value="">Choisissez</option>
            {opts.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        );
      }
      case 'textarea':
        return <textarea {...common} rows={4} maxLength={3000} placeholder={f.placeholder} value={str} onChange={(e) => onChange(e.target.value)} className="s-input" />;
      case 'money':
        return (
          <div className="relative">
            <input {...common} type="number" inputMode="numeric" min={f.min ?? 0} step="1" placeholder={f.placeholder} value={str} onChange={(e) => onChange(e.target.value)} className="s-input pr-9" />
            <span aria-hidden="true" className="absolute top-1/2 right-3.5 -translate-y-1/2 text-(--s-muted)">€</span>
          </div>
        );
      default: {
        const type =
          f.type === 'email' ? 'email' : f.type === 'tel' ? 'tel' : f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text';
        const auto =
          (f.mapTo && AUTOCOMPLETE[f.mapTo]) || (f.autofill === 'address' ? 'street-address' : f.autofill === 'city' ? 'address-level2' : undefined);
        return (
          <input
            {...common}
            type={type}
            inputMode={f.type === 'postal_code' || f.type === 'number' ? 'numeric' : f.type === 'tel' ? 'tel' : undefined}
            maxLength={f.type === 'postal_code' ? 5 : 300}
            min={f.type === 'number' ? f.min : undefined}
            max={f.type === 'number' ? f.max : undefined}
            autoComplete={auto ?? 'off'}
            placeholder={f.placeholder}
            value={str}
            onChange={(e) => onChange(e.target.value)}
            className="s-input"
          />
        );
      }
    }
  })();

  return (
    <div>
      <label htmlFor={id} className="s-label">
        {label}
      </label>
      {control}
      {help}
      {err}
    </div>
  );
}
