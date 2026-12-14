import Link from 'next/link';
import { notFound } from 'next/navigation';
import { asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { partnerProducts, partners, questionnaireQuestions, questionnaires, questionnaireVersions, users } from '@/lib/db/schema';
import { requireEc } from '@/lib/espace-client/server';
import { FILE_FORMATS } from '@/lib/espace-client/config';
import { checkDefinition } from '@/lib/espace-client/questionnaire/engine';
import { loadDraftDefinition } from '@/lib/espace-client/questionnaire/draft';
import {
  CLAIM_TARGET_FIELDS,
  CONDITION_OPS,
  CONDITION_SOURCES,
  QUESTION_TYPES,
  questionTypeLabel,
  RULE_ACTIONS,
  type QuestionRule,
} from '@/lib/espace-client/questionnaire/types';
import {
  addRule,
  addTarget,
  deleteQuestion,
  deleteQuestionnaire,
  duplicateQuestionnaire,
  moveQuestion,
  publishVersion,
  removeRule,
  removeTarget,
  saveQuestion,
  saveQuestionnaire,
  setQuestionnaireActive,
} from '@/lib/espace-client/actions/admin-questionnaires';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Badge, Card, PageHeader } from '@/components/admin/ui';
import { dateFr } from '@/components/admin/espace-client/parts';

type QuestionRow = typeof questionnaireQuestions.$inferSelect;

const opLabel = (op: string) => CONDITION_OPS.find((o) => o.value === op)?.label ?? op;
const sourceLabel = (s: string) => CONDITION_SOURCES.find((o) => o.value === s)?.label ?? s;

function describeRule(r: QuestionRule): string {
  const action = RULE_ACTIONS.find((a) => a.value === r.action)?.label ?? r.action;
  const conds = r.when.conditions
    .map((c) => `${c.source === 'answer' ? `« ${c.field} »` : `${sourceLabel(c.source)} « ${c.field} »`} ${opLabel(c.op)}${c.value !== undefined ? ` ${Array.isArray(c.value) ? c.value.join(', ') : String(c.value)}` : ''}`)
    .join(r.when.mode === 'any' ? ' OU ' : ' ET ');
  const extra = r.action === 'goto' ? ` → ${r.target}` : r.action === 'request_document' ? ` → « ${r.documentLabel} »` : '';
  return `${action}${extra}${conds ? ` [${conds}]` : ' [toujours]'}`;
}

/** Champs d'une question (création ou modification). */
function QuestionFields({ q, questionnaireId }: { q?: QuestionRow; questionnaireId: string }) {
  const v = (q?.validation ?? {}) as Record<string, string | number | undefined>;
  const up = (q?.upload ?? {}) as { accept?: string[]; maxFiles?: number; maxSizeMb?: number; capture?: boolean };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="questionnaireId" value={questionnaireId} />
      {q && <input type="hidden" name="id" value={q.id} />}
      <label className="block">
        <span className="field-label">Identifiant (technique)</span>
        <input name="key" required pattern="[a-z0-9_]{1,60}" defaultValue={q?.key ?? ''} className="field-input font-mono" />
      </label>
      <label className="block">
        <span className="field-label">Type de réponse</span>
        <select name="type" defaultValue={q?.type ?? ''} required className="field-input">
          <option value="" disabled>Choisir…</option>
          {QUESTION_TYPES.map((t) => (
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>
      </label>
      <label className="block sm:col-span-2">
        <span className="field-label">Libellé de la question</span>
        <input name="label" required defaultValue={q?.label ?? ''} className="field-input" />
      </label>
      <label className="block sm:col-span-2">
        <span className="field-label">Message de l’assistant (facultatif, sinon le libellé)</span>
        <textarea name="botMessage" rows={2} defaultValue={q?.botMessage ?? ''} className="field-input" />
      </label>
      <label className="block sm:col-span-2">
        <span className="field-label">Aide affichée sous la question</span>
        <input name="description" defaultValue={q?.description ?? ''} className="field-input" />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="required" defaultChecked={q?.required ?? false} /> Réponse obligatoire
      </label>
      <label className="block">
        <span className="field-label">Alimente le champ</span>
        <select name="targetField" defaultValue={q?.targetField ?? ''} className="field-input">
          {CLAIM_TARGET_FIELDS.map((f) => (
            <option key={f.value} value={f.value}>{f.label}</option>
          ))}
        </select>
      </label>
      <label className="block sm:col-span-2">
        <span className="field-label">Choix de réponse (choix unique ou multiple) — une ligne par choix : valeur|libellé</span>
        <textarea name="choices" rows={4} defaultValue={q?.choices.map((c) => `${c.value}|${c.label}`).join('\n') ?? ''} className="field-input font-mono text-sm" />
        <span className="text-xs text-muted">Aucun choix n’est présélectionné côté client.</span>
      </label>
      <details className="sm:col-span-2">
        <summary className="cursor-pointer text-sm font-semibold">Validation et message d’erreur</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {(
            [
              ['minLength', 'Longueur min.'],
              ['maxLength', 'Longueur max.'],
              ['min', 'Valeur min.'],
              ['max', 'Valeur max.'],
              ['minSelections', 'Sélections min.'],
              ['maxSelections', 'Sélections max.'],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="block">
              <span className="field-label">{label}</span>
              <input name={k} type="number" step="any" defaultValue={v[k] ?? ''} className="field-input" />
            </label>
          ))}
          <label className="block">
            <span className="field-label">Date min. (AAAA-MM-JJ ou today)</span>
            <input name="minDate" defaultValue={v.minDate ?? ''} className="field-input" />
          </label>
          <label className="block">
            <span className="field-label">Date max. (AAAA-MM-JJ ou today)</span>
            <input name="maxDate" defaultValue={v.maxDate ?? ''} className="field-input" />
          </label>
          <label className="block">
            <span className="field-label">Expression régulière</span>
            <input name="pattern" defaultValue={v.pattern ?? ''} className="field-input font-mono" />
          </label>
          <label className="block sm:col-span-3">
            <span className="field-label">Message d’erreur personnalisé</span>
            <input name="errorMessage" defaultValue={q?.errorMessage ?? ''} className="field-input" />
          </label>
        </div>
      </details>
      <details className="sm:col-span-2">
        <summary className="cursor-pointer text-sm font-semibold">Envoi de fichiers ou de photographies</summary>
        <div className="mt-2 space-y-2">
          <p className="text-xs text-muted">Formats acceptés pour cette question (parmi ceux autorisés dans les paramètres ; aucun coché = tous ceux des paramètres).</p>
          <div className="flex flex-wrap gap-3 text-sm">
            {FILE_FORMATS.map((f) => (
              <label key={f.mime} className="flex items-center gap-1">
                <input type="checkbox" name="accept" value={f.mime} defaultChecked={up.accept?.includes(f.mime)} /> {f.label}
              </label>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="block">
              <span className="field-label">Fichiers max.</span>
              <input name="maxFiles" type="number" min={1} defaultValue={up.maxFiles ?? ''} className="field-input" />
            </label>
            <label className="block">
              <span className="field-label">Taille max. (Mo)</span>
              <input name="maxSizeMb" type="number" step="0.1" min={0.1} max={4} defaultValue={up.maxSizeMb ?? ''} className="field-input" />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="capture" defaultChecked={up.capture ?? false} /> Proposer l’appareil photo
            </label>
          </div>
        </div>
      </details>
    </div>
  );
}

function RuleForm({ q, keys }: { q: QuestionRow; keys: string[] }) {
  const after = keys.slice(keys.indexOf(q.key) + 1);
  const before = keys.slice(0, keys.indexOf(q.key) + 1);
  return (
    <ActionForm action={addRule} submitLabel="Ajouter la règle" inlineSubmit resetOnSuccess className="mt-3 rounded-xl border border-line p-3">
      <input type="hidden" name="questionId" value={q.id} />
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="block sm:col-span-2">
          <span className="field-label">Action</span>
          <select name="action" className="field-input">
            {RULE_ACTIONS.map((a) => (
              <option key={a.value} value={a.value}>{a.label}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="field-label">Combinaison</span>
          <select name="mode" className="field-input">
            <option value="all">Toutes les conditions</option>
            <option value="any">Au moins une condition</option>
          </select>
        </label>
      </div>
      <datalist id={`keys-${q.id}`}>
        {before.map((k) => (
          <option key={k} value={k} />
        ))}
      </datalist>
      {[0, 1, 2].map((i) => (
        <div key={i} className="mt-2 grid gap-2 sm:grid-cols-4">
          <select name={`source_${i}`} className="field-input" aria-label={`Source ${i + 1}`}>
            {CONDITION_SOURCES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
          <input name={`field_${i}`} list={`keys-${q.id}`} placeholder="Question ou champ" className="field-input font-mono" aria-label={`Champ ${i + 1}`} />
          <select name={`op_${i}`} className="field-input" aria-label={`Opérateur ${i + 1}`}>
            {CONDITION_OPS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <input name={`value_${i}`} placeholder="Valeur (liste : a, b)" className="field-input" aria-label={`Valeur ${i + 1}`} />
        </div>
      ))}
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label className="block">
          <span className="field-label">Question suivante (action « passer à »)</span>
          <select name="target" className="field-input" defaultValue="">
            <option value="">—</option>
            {after.map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="field-label">Justificatif demandé (action « demander un justificatif »)</span>
          <input name="documentLabel" className="field-input" />
        </label>
      </div>
      <p className="mt-1 text-xs text-muted">Les lignes de condition dont le champ est vide sont ignorées. Une condition « Réponse » ne peut porter que sur une question précédente.</p>
    </ActionForm>
  );
}

export default async function QuestionnaireEditor({ params }: PageProps<'/admin/espace-client/questionnaires/[id]'>) {
  await requireEc('ec:questionnaires');
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [q] = await db.select().from(questionnaires).where(eq(questionnaires.id, id));
  if (!q) notFound();
  const [questions, versions, partnerRows, products, draft] = await Promise.all([
    db.select().from(questionnaireQuestions).where(eq(questionnaireQuestions.questionnaireId, id)).orderBy(asc(questionnaireQuestions.position)),
    db
      .select({ v: questionnaireVersions, author: users.name })
      .from(questionnaireVersions)
      .leftJoin(users, eq(users.id, questionnaireVersions.publishedById))
      .where(eq(questionnaireVersions.questionnaireId, id))
      .orderBy(desc(questionnaireVersions.version)),
    db.select({ id: partners.id, name: partners.name }).from(partners).orderBy(partners.name),
    db.select({ id: partnerProducts.id, name: partnerProducts.name, partnerId: partnerProducts.partnerId }).from(partnerProducts).orderBy(partnerProducts.name),
    loadDraftDefinition(id),
  ]);
  const keys = questions.map((x) => x.key);
  const problems = draft ? checkDefinition(draft.def) : [];
  const settings = (q.draftSettings ?? {}) as { introMessage?: string; endMessage?: string };
  const current = versions.find((x) => x.v.id === q.currentVersionId);
  const partnerName = (pid?: string | null) => partnerRows.find((p) => p.id === pid)?.name;
  const productName = (pid?: string | null) => products.find((p) => p.id === pid)?.name;
  const draftChanged = current ? JSON.stringify(current.v.definition) !== JSON.stringify(draft?.def) : true;

  return (
    <>
      <PageHeader
        title={q.name}
        back={{ href: '/admin/espace-client/questionnaires', label: 'Questionnaires' }}
        description={
          <>
            {q.active ? <Badge tone="bg-emerald-100 text-emerald-800">Actif</Badge> : <Badge>Inactif</Badge>} · version publiée : {current ? `v${current.v.version}` : 'aucune'}
            {draftChanged && current ? ' · brouillon modifié depuis la dernière publication' : ''}
          </>
        }
        actions={
          <>
            <Link className="btn-secondary btn-sm" href={`/admin/espace-client/questionnaires/${q.id}/apercu`}>Aperçu du brouillon</Link>
            {q.active ? (
              <RunButton action={setQuestionnaireActive.bind(null, q.id, false)}>Désactiver</RunButton>
            ) : (
              <RunButton action={setQuestionnaireActive.bind(null, q.id, true)}>Activer</RunButton>
            )}
            <RunButton action={duplicateQuestionnaire.bind(null, q.id)}>Dupliquer</RunButton>
            <DangerButton action={deleteQuestionnaire.bind(null, q.id)} label="Supprimer" />
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={`Questions (${questions.length})`}>
            <ol className="space-y-3">
              {questions.map((x, i) => (
                <li key={x.id} className="rounded-xl border border-line p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-bold">
                        {i + 1}. {x.label} {x.required && <span className="text-err">*</span>}
                      </p>
                      <p className="text-xs text-muted">
                        <code>{x.key}</code> · {questionTypeLabel(x.type)}
                        {x.choices.length ? ` · ${x.choices.length} choix` : ''}
                        {x.targetField ? ` · alimente ${CLAIM_TARGET_FIELDS.find((f) => f.value === x.targetField)?.label}` : ''}
                      </p>
                    </div>
                    <span className="flex gap-2 text-sm">
                      {i > 0 && <RunButton action={moveQuestion.bind(null, x.id, 'up')} className="link">↑</RunButton>}
                      {i < questions.length - 1 && <RunButton action={moveQuestion.bind(null, x.id, 'down')} className="link">↓</RunButton>}
                      <DangerButton action={deleteQuestion.bind(null, x.id)} label="Supprimer" />
                    </span>
                  </div>
                  {(x.rules as QuestionRule[]).length > 0 && (
                    <ul className="mt-2 space-y-1 text-sm">
                      {(x.rules as QuestionRule[]).map((r) => (
                        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-mist px-2 py-1">
                          <span>{describeRule(r)}</span>
                          <RunButton action={removeRule.bind(null, x.id, r.id)} className="text-xs text-err underline">Retirer</RunButton>
                        </li>
                      ))}
                    </ul>
                  )}
                  <details className="mt-2">
                    <summary className="cursor-pointer text-sm font-semibold">Modifier</summary>
                    <ActionForm action={saveQuestion} submitLabel="Enregistrer la question" className="mt-2">
                      <QuestionFields q={x} questionnaireId={q.id} />
                    </ActionForm>
                  </details>
                  <details className="mt-1">
                    <summary className="cursor-pointer text-sm font-semibold">Ajouter une règle conditionnelle</summary>
                    <RuleForm q={x} keys={keys} />
                  </details>
                </li>
              ))}
              {!questions.length && <li className="text-sm text-muted">Aucune question. Ajoutez la première ci-dessous.</li>}
            </ol>
          </Card>
          <Card title="Ajouter une question">
            <ActionForm action={saveQuestion} submitLabel="Ajouter" resetOnSuccess>
              <QuestionFields questionnaireId={q.id} />
            </ActionForm>
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Publication">
            {problems.length > 0 ? (
              <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-err">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            ) : (
              <p className="mb-3 text-sm text-ok">Le brouillon est cohérent.</p>
            )}
            <ActionForm action={publishVersion} submitLabel="Publier une nouvelle version" inlineSubmit className="space-y-2">
              <input type="hidden" name="questionnaireId" value={q.id} />
              <input name="note" placeholder="Note de version (facultatif)" className="field-input" aria-label="Note de version" />
            </ActionForm>
            <ul className="mt-4 space-y-1 text-sm">
              {versions.map(({ v, author }) => (
                <li key={v.id}>
                  <strong>v{v.version}</strong> · {dateFr(v.createdAt)}
                  {author ? ` · ${author}` : ''}
                  {v.id === q.currentVersionId && <Badge tone="bg-emerald-100 text-emerald-800">en cours</Badge>}
                  {v.note && <span className="block text-xs text-muted">{v.note}</span>}
                </li>
              ))}
            </ul>
          </Card>

          <Card title="Paramètres">
            <ActionForm action={saveQuestionnaire}>
              <input type="hidden" name="id" value={q.id} />
              <div className="space-y-3">
                <label className="block">
                  <span className="field-label">Nom</span>
                  <input name="name" required defaultValue={q.name} className="field-input" />
                </label>
                <label className="block">
                  <span className="field-label">Description (interne)</span>
                  <textarea name="description" rows={2} defaultValue={q.description ?? ''} className="field-input" />
                </label>
                <label className="block">
                  <span className="field-label">Message d’accueil de l’assistant</span>
                  <textarea name="introMessage" rows={3} defaultValue={settings.introMessage ?? ''} className="field-input" />
                </label>
                <label className="block">
                  <span className="field-label">Message avant le récapitulatif</span>
                  <textarea name="endMessage" rows={3} defaultValue={settings.endMessage ?? ''} className="field-input" />
                </label>
              </div>
            </ActionForm>
          </Card>

          <Card title="Associations">
            <p className="mb-2 text-xs text-muted">Sans association, le questionnaire est proposé pour tous les contrats. Une association limite le questionnaire aux contrats qui correspondent à tous ses critères renseignés.</p>
            <ul className="mb-3 space-y-1 text-sm">
              {q.targets.map((t, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-mist px-2 py-1">
                  <span>
                    {[
                      t.partnerId && `Partenaire : ${partnerName(t.partnerId) ?? '?'}`,
                      t.productId && `Produit : ${productName(t.productId) ?? '?'}`,
                      t.contractType && `Type de contrat : ${t.contractType}`,
                      t.claimType && `Type de sinistre : ${t.claimType}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  <RunButton action={removeTarget.bind(null, q.id, i)} className="text-xs text-err underline">Retirer</RunButton>
                </li>
              ))}
              {!q.targets.length && <li className="text-muted">Aucune association.</li>}
            </ul>
            <ActionForm action={addTarget} submitLabel="Ajouter" inlineSubmit className="space-y-2">
              <input type="hidden" name="questionnaireId" value={q.id} />
              <select name="partnerId" className="field-input" aria-label="Partenaire" defaultValue="">
                <option value="">Partenaire : tous</option>
                {partnerRows.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <select name="productId" className="field-input" aria-label="Produit" defaultValue="">
                <option value="">Produit : tous</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{partnerName(p.partnerId)} — {p.name}</option>
                ))}
              </select>
              <input name="contractType" placeholder="Type de contrat (tel que saisi sur les contrats)" className="field-input" aria-label="Type de contrat" />
              <input name="claimType" placeholder="Type de sinistre (libellé libre)" className="field-input" aria-label="Type de sinistre" />
            </ActionForm>
          </Card>
        </div>
      </div>
    </>
  );
}
