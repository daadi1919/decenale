'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { buttonHtml, escapeHtml, htmlToText, renderTemplate, sanitizeEmailHtml, wrapEmailHtml } from '@/lib/emailing/text';

export interface EditorVariable {
  key: string;
  label: string;
}

/**
 * Éditeur visuel d'e-mail : mise en forme, liens, images, boutons, variables, source HTML,
 * aperçu ordinateur / mobile (cadre isolé, scripts interdits). Le HTML est nettoyé côté serveur.
 */
export function TemplateEditor({
  defaults,
  variables,
  sample,
  fallbacks,
}: {
  defaults: { name: string; description: string; subject: string; html: string; text: string; status: string };
  variables: EditorVariable[];
  sample: Record<string, string>;
  fallbacks: Record<string, string>;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const [html, setHtml] = useState(defaults.html);
  const [text, setText] = useState(defaults.text);
  const [subject, setSubject] = useState(defaults.subject);
  const [mode, setMode] = useState<'visual' | 'source'>('visual');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [target, setTarget] = useState<'body' | 'subject'>('body');
  const [autoText, setAutoText] = useState(!defaults.text);

  useEffect(() => {
    if (editorRef.current && mode === 'visual' && editorRef.current.innerHTML !== html) editorRef.current.innerHTML = html;
    // Uniquement au changement de mode : sinon le curseur sauterait à chaque frappe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const sync = () => {
    const v = editorRef.current?.innerHTML ?? '';
    setHtml(v);
  };
  const exec = (cmd: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, value);
    sync();
  };
  const insertHtml = (fragment: string) => {
    if (mode === 'source') {
      setHtml((h) => h + fragment);
      return;
    }
    exec('insertHTML', fragment);
  };
  const insertVariable = (key: string) => {
    const token = `{{${key}}}`;
    if (target === 'subject') {
      const el = subjectRef.current;
      const pos = el?.selectionStart ?? subject.length;
      setSubject((s) => s.slice(0, pos) + token + s.slice(pos));
      return;
    }
    insertHtml(escapeHtml(token));
  };
  // Panneau d'insertion (lien, image, bouton) : la sélection est mémorisée puis restaurée.
  const savedRange = useRef<Range | null>(null);
  const [panel, setPanel] = useState<null | 'link' | 'image' | 'button'>(null);
  const [panelUrl, setPanelUrl] = useState('');
  const [panelText, setPanelText] = useState('');
  const [panelError, setPanelError] = useState('');
  const openPanel = (kind: 'link' | 'image' | 'button') => {
    const sel = window.getSelection();
    savedRange.current = sel && sel.rangeCount && editorRef.current?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    setPanel(kind);
    setPanelUrl(kind === 'image' ? 'https://' : '{{lien_devis}}');
    setPanelText(kind === 'button' ? 'Demander mon devis' : '');
    setPanelError('');
  };
  const applyPanel = () => {
    const url = panelUrl.trim();
    const okUrl = /^https:\/\/\S+$/.test(url) || /^mailto:\S+$/.test(url) || /^\{\{\s*[a-z_]+\s*\}\}$/i.test(url);
    if (!okUrl || (panel === 'image' && !url.startsWith('https://'))) return setPanelError(panel === 'image' ? 'Adresse https obligatoire.' : 'Adresse https, mailto: ou variable {{…}} attendue.');
    if (mode === 'visual' && savedRange.current) {
      editorRef.current?.focus();
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(savedRange.current);
    }
    if (panel === 'link') {
      if (savedRange.current && !savedRange.current.collapsed && mode === 'visual') exec('createLink', url);
      else insertHtml(`<a href="${escapeHtml(url)}">${escapeHtml(panelText || url)}</a>`);
    } else if (panel === 'image') insertHtml(`<img src="${escapeHtml(url)}" alt="${escapeHtml(panelText)}" style="max-width:100%;height:auto">`);
    else if (panel === 'button') insertHtml(buttonHtml(panelText || 'En savoir plus', url));
    setPanel(null);
  };

  const preview = useMemo(() => {
    const opts = { fallbacks, rawHtml: ['signature'] };
    const body = renderTemplate(sanitizeEmailHtml(html), sample, { ...opts, html: true });
    const subj = renderTemplate(subject, sample, { ...opts, html: false });
    return { doc: wrapEmailHtml(body.output, { footerHtml: escapeHtml('Pied de page légal ajouté automatiquement (entreprise, adresse, désinscription).') }), subject: subj.output, missing: [...new Set([...body.missing, ...subj.missing])] };
  }, [html, subject, sample, fallbacks]);

  const finalText = autoText ? htmlToText(html) : text;
  const btn = 'cursor-pointer rounded-lg border border-line bg-white px-2.5 py-1 text-sm font-semibold text-navy hover:bg-mist';

  return (
    <div className="grid gap-5">
      <div className="grid gap-4 md:grid-cols-2">
        <label className="field-label">
          Nom du modèle
          <input name="name" required defaultValue={defaults.name} className="field-input" maxLength={150} />
        </label>
        <label className="field-label">
          Statut
          <select name="status" defaultValue={defaults.status} className="field-input">
            <option value="draft">Brouillon</option>
            <option value="active">Actif (utilisable dans une campagne)</option>
            <option value="inactive">Inactif</option>
          </select>
        </label>
        <label className="field-label md:col-span-2">
          Description
          <input name="description" defaultValue={defaults.description} className="field-input" maxLength={2000} />
        </label>
        <label className="field-label md:col-span-2">
          Objet
          <input ref={subjectRef} name="subject" required value={subject} onChange={(e) => setSubject(e.target.value)} onFocus={() => setTarget('subject')} className="field-input" maxLength={300} />
        </label>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-1.5" role="toolbar" aria-label="Mise en forme">
            <button type="button" className={btn} onClick={() => exec('bold')} aria-label="Gras"><b>G</b></button>
            <button type="button" className={btn} onClick={() => exec('italic')} aria-label="Italique"><i>I</i></button>
            <button type="button" className={btn} onClick={() => exec('underline')} aria-label="Souligné"><u>S</u></button>
            <button type="button" className={btn} onClick={() => exec('formatBlock', 'h2')}>Titre</button>
            <button type="button" className={btn} onClick={() => exec('formatBlock', 'p')}>Paragraphe</button>
            <button type="button" className={btn} onClick={() => exec('insertUnorderedList')}>Liste</button>
            <button type="button" className={btn} onClick={() => openPanel('link')}>Lien</button>
            <button type="button" className={btn} onClick={() => openPanel('image')}>Image</button>
            <button type="button" className={btn} onClick={() => openPanel('button')}>Bouton</button>
            <button type="button" className={btn} onClick={() => exec('removeFormat')}>Effacer le style</button>
            <button type="button" className={`${btn} ml-auto`} onClick={() => setMode(mode === 'visual' ? 'source' : 'visual')} aria-pressed={mode === 'source'}>
              {mode === 'visual' ? 'Source HTML' : 'Éditeur visuel'}
            </button>
          </div>
          <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-semibold text-muted">Insérer une variable dans {target === 'subject' ? 'l’objet' : 'le corps'} :</span>
            <select
              className="field-input min-h-8 w-auto py-1 text-xs"
              value=""
              onChange={(e) => {
                if (e.target.value) insertVariable(e.target.value);
                e.target.value = '';
              }}
              aria-label="Variable"
            >
              <option value="">Choisir…</option>
              {variables.map((v) => (
                <option key={v.key} value={v.key}>{`{{${v.key}}}`} — {v.label}</option>
              ))}
            </select>
          </div>
          {panel && (
            <div className="mb-2 grid gap-2 rounded-xl border border-brand/40 bg-sky/40 p-3 text-sm sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
              <label className="grid text-xs font-semibold text-muted">
                {panel === 'image' ? 'Adresse https de l’image' : 'Adresse (https://…, mailto: ou {{lien_devis}})'}
                <input value={panelUrl} onChange={(e) => setPanelUrl(e.target.value)} className="field-input mt-1 min-h-9 py-1 text-sm" autoFocus />
              </label>
              <label className="grid text-xs font-semibold text-muted">
                {panel === 'image' ? 'Texte alternatif' : panel === 'button' ? 'Texte du bouton' : 'Texte du lien (si rien n’est sélectionné)'}
                <input value={panelText} onChange={(e) => setPanelText(e.target.value)} className="field-input mt-1 min-h-9 py-1 text-sm" />
              </label>
              <button type="button" className="btn btn-sm" onClick={applyPanel}>Insérer</button>
              <button type="button" className="text-sm text-muted underline" onClick={() => setPanel(null)}>Annuler</button>
              {panelError && <p role="alert" className="text-sm text-err sm:col-span-4">{panelError}</p>}
            </div>
          )}
          {mode === 'visual' ? (
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              role="textbox"
              aria-multiline="true"
              aria-label="Corps de l’e-mail"
              onInput={sync}
              onBlur={sync}
              onFocus={() => setTarget('body')}
              className="min-h-80 rounded-xl border border-line bg-white p-4 text-[15px] leading-relaxed outline-none focus:border-brand [&_a]:text-brand [&_a]:underline [&_h2]:text-xl [&_h2]:font-bold [&_ul]:list-disc [&_ul]:pl-6"
            />
          ) : (
            <textarea value={html} onChange={(e) => setHtml(e.target.value)} onFocus={() => setTarget('body')} className="field-input min-h-80 font-mono text-xs" aria-label="Source HTML" spellCheck={false} />
          )}
          <input type="hidden" name="html" value={html} />
          <details className="mt-3 rounded-xl border border-line bg-white p-3">
            <summary className="cursor-pointer text-sm font-semibold text-navy">Version texte (clients sans HTML)</summary>
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={autoText} onChange={(e) => setAutoText(e.target.checked)} /> Générer automatiquement depuis le HTML
            </label>
            <textarea value={finalText} readOnly={autoText} onChange={(e) => setText(e.target.value)} className="field-input mt-2 min-h-40 font-mono text-xs" aria-label="Version texte" />
            <input type="hidden" name="text" value={autoText ? '' : text} />
          </details>
        </div>

        <div>
          <div className="mb-2 flex items-center gap-2">
            <span className="text-sm font-semibold text-muted">Aperçu (contact fictif) :</span>
            <button type="button" className={btn} aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}>Ordinateur</button>
            <button type="button" className={btn} aria-pressed={device === 'mobile'} onClick={() => setDevice('mobile')}>Mobile</button>
          </div>
          <div className="rounded-xl border border-line bg-mist p-3">
            <div className="mb-2 truncate rounded-lg bg-white px-3 py-2 text-sm"><span className="text-muted">Objet : </span><strong>{preview.subject || '—'}</strong></div>
            <iframe title="Aperçu de l’e-mail" sandbox="" srcDoc={preview.doc} className={`mx-auto block h-[560px] rounded-lg border border-line bg-white ${device === 'mobile' ? 'w-[375px]' : 'w-full'}`} />
          </div>
          {preview.missing.length > 0 && (
            <p role="alert" className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Variables sans valeur pour ce contact fictif : {preview.missing.map((m) => `{{${m}}}`).join(', ')}. Un e-mail dont une variable reste sans valeur n’est jamais envoyé : ajoutez une valeur de remplacement ({'{{prenom|Madame, Monsieur}}'}) ou dans la configuration.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
