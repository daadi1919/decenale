import { notFound } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { formDefinitions } from '@/lib/db/schema';
import { requireUser } from '@/lib/auth/session';
import { saveFormAction } from '@/lib/admin/site-actions';
import type { EditorField } from '@/lib/admin/editor-types';
import { AUTOFILL_LABELS, CORE_MAPPING_LABELS, FIELD_TYPE_LABELS } from '@/lib/forms/types';
import { ActionForm } from '@/components/admin/ActionForm';
import { JsonField } from '@/components/admin/SchemaEditor';
import { PageHeader } from '@/components/admin/ui';

const opts = (m: Record<string, string>) => Object.entries(m).map(([value, label]) => ({ value, label }));

const FIELDS: EditorField[] = [
  { kind: 'text', key: 'name', label: 'Nom interne' },
  { kind: 'boolean', key: 'active', label: 'Formulaire actif' },
  { kind: 'text', key: 'submitLabel', label: 'Texte du bouton d’envoi' },
  { kind: 'text', key: 'successTitle', label: 'Titre du message de confirmation' },
  { kind: 'textarea', key: 'successMessage', label: 'Message de confirmation', rows: 2, help: 'Ne promettez ni tarif ni garantie : la demande n’est qu’une demande d’étude.' },
  { kind: 'textarea', key: 'consentText', label: 'Mention d’information sous le bouton (Markdown)', rows: 3, help: '{{privacy.retentionNotice}} reprend la mention définie dans les paramètres RGPD.' },
  {
    kind: 'list',
    key: 'steps',
    label: 'Étapes',
    help: 'La demande est enregistrée à l’étape qui contient la case de consentement ; les étapes suivantes sont des précisions facultatives.',
    itemLabel: 'Étape',
    titleKey: 'legend',
    fields: [
      { kind: 'text', key: 'id', label: 'Identifiant technique', help: 'Minuscules et tirets, ex. « entreprise ».' },
      { kind: 'text', key: 'title', label: 'Libellé court (barre de progression)' },
      { kind: 'text', key: 'legend', label: 'Titre de l’étape' },
      { kind: 'textarea', key: 'intro', label: 'Texte d’introduction', rows: 2 },
      {
        kind: 'list',
        key: 'fields',
        label: 'Champs',
        itemLabel: 'Champ',
        titleKey: 'label',
        fields: [
          { kind: 'text', key: 'label', label: 'Libellé' },
          { kind: 'text', key: 'key', label: 'Clé technique', help: 'Unique, lettres et chiffres (ex. « turnover »). Ne la changez pas sur un champ existant.' },
          { kind: 'select', key: 'type', label: 'Type', options: opts(FIELD_TYPE_LABELS) },
          { kind: 'boolean', key: 'required', label: 'Obligatoire' },
          { kind: 'select', key: 'width', label: 'Largeur', options: [{ value: 'full', label: 'Pleine largeur' }, { value: 'half', label: 'Demi-largeur' }] },
          { kind: 'text', key: 'placeholder', label: 'Exemple dans le champ' },
          { kind: 'text', key: 'help', label: 'Aide sous le champ' },
          { kind: 'strings', key: 'options', label: 'Options (une par ligne)', help: 'Pour les listes et choix. Pour « Métier », options ajoutées à la liste des métiers.' },
          { kind: 'select', key: 'mapTo', label: 'Rattacher à la fiche prospect', options: opts(CORE_MAPPING_LABELS), help: 'Alimente les colonnes de recherche et d’export.' },
          { kind: 'select', key: 'autofill', label: 'Pré-remplir avec la recherche SIREN', options: opts(AUTOFILL_LABELS) },
          { kind: 'boolean', key: 'allowNone', label: 'SIREN : proposer « entreprise en création / pas de numéro »' },
          { kind: 'number', key: 'min', label: 'Valeur minimale (nombres)' },
          { kind: 'number', key: 'max', label: 'Valeur maximale (nombres)' },
        ],
      },
    ],
  },
];

export default async function FormEditPage(props: PageProps<'/admin/formulaires/[key]'>) {
  await requireUser('forms:write');
  const { key } = await props.params;
  const [form] = await db.select().from(formDefinitions).where(eq(formDefinitions.key, key));
  if (!form) notFound();
  const initial = JSON.parse(
    JSON.stringify({ name: form.name, active: form.active, submitLabel: form.submitLabel, successTitle: form.successTitle, successMessage: form.successMessage, consentText: form.consentText, steps: form.steps }),
  );
  return (
    <>
      <PageHeader title={form.name} back={{ href: '/admin/formulaires', label: 'Formulaires' }} description={<>Clé : <code>{form.key}</code></>} />
      <ActionForm action={saveFormAction.bind(null, form.key)}>
        <div className="rounded-2xl border border-line bg-white p-5 sm:p-6">
          <JsonField name="payload" fields={FIELDS} initial={initial} />
        </div>
      </ActionForm>
    </>
  );
}
