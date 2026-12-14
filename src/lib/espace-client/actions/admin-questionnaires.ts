'use server';
/**
 * Éditeur de questionnaires : tout le contenu (questions, choix, règles, cibles) est saisi par
 * l'administrateur. Les modifications portent sur un brouillon ; la publication crée une
 * version figée, copiée dans chaque nouvelle déclaration.
 */
import { and, asc, count, desc, eq, gt, lt, max } from 'drizzle-orm';
import { db } from '@/lib/db';
import { claims, questionnaireQuestions, questionnaires, questionnaireVersions } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { checkDefinition } from '../questionnaire/engine';
import { loadDraftDefinition } from '../questionnaire/draft';
import {
  CLAIM_TARGET_FIELDS,
  CONDITION_OPS,
  CONDITION_SOURCES,
  QUESTION_TYPE_VALUES,
  RULE_ACTIONS,
  type Condition,
  type ConditionOp,
  type ConditionSource,
  type QuestionRule,
  type QuestionType,
  type RuleAction,
} from '../questionnaire/types';
import { FILE_MIMES } from '../config';
import { ecLog } from '../server';
import { all, bool, done, fail, guard, isUuid, optNum, refresh, str } from './admin-common';

const page = (id: string) => `/admin/espace-client/questionnaires/${id}`;

/* ───────────── Questionnaires ───────────── */

export async function saveQuestionnaire(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:questionnaires');
  if ('error' in g) return g.error;
  const id = str(fd, 'id');
  const name = str(fd, 'name').slice(0, 200);
  if (name.length < 2) return fail('Nom du questionnaire requis.');
  const values = {
    name,
    description: str(fd, 'description').slice(0, 2000) || null,
    draftSettings: { introMessage: str(fd, 'introMessage').slice(0, 4000), endMessage: str(fd, 'endMessage').slice(0, 4000) },
  };
  if (id) {
    if (!isUuid(id)) return fail('Questionnaire inconnu.');
    await db.update(questionnaires).set({ ...values, updatedAt: new Date() }).where(eq(questionnaires.id, id));
    refresh(page(id), '/admin/espace-client/questionnaires');
    return done('Questionnaire enregistré (brouillon).');
  }
  const [row] = await db.insert(questionnaires).values(values).returning({ id: questionnaires.id });
  refresh('/admin/espace-client/questionnaires');
  return done('Questionnaire créé (inactif).', row!.id);
}

export async function setQuestionnaireActive(id: string, active: boolean): Promise<ActionResult> {
  const g = await guard('ec:questionnaires');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Questionnaire inconnu.');
  const [q] = await db.select().from(questionnaires).where(eq(questionnaires.id, id));
  if (!q) return fail('Questionnaire inconnu.');
  if (active && !q.currentVersionId) return fail('Publiez une version avant d’activer le questionnaire.');
  await db.update(questionnaires).set({ active: Boolean(active), updatedAt: new Date() }).where(eq(questionnaires.id, id));
  await ecLog('info', 'questionnaire', `Questionnaire « ${q.name} » ${active ? 'activé' : 'désactivé'} par ${g.user.email}`);
  refresh(page(id), '/admin/espace-client/questionnaires');
  return done(active ? 'Questionnaire activé : il est proposé aux clients concernés.' : 'Questionnaire désactivé.');
}

export async function duplicateQuestionnaire(id: string): Promise<ActionResult> {
  const g = await guard('ec:questionnaires');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Questionnaire inconnu.');
  const [q] = await db.select().from(questionnaires).where(eq(questionnaires.id, id));
  if (!q) return fail('Questionnaire inconnu.');
  const rows = await db.select().from(questionnaireQuestions).where(eq(questionnaireQuestions.questionnaireId, id)).orderBy(asc(questionnaireQuestions.position));
  const newId = await db.transaction(async (tx) => {
    const [copy] = await tx
      .insert(questionnaires)
      .values({ name: `${q.name} (copie)`.slice(0, 200), description: q.description, targets: q.targets, draftSettings: q.draftSettings, active: false })
      .returning({ id: questionnaires.id });
    if (rows.length)
      await tx.insert(questionnaireQuestions).values(
        rows.map((r) => ({
          questionnaireId: copy!.id,
          key: r.key,
          position: r.position,
          type: r.type,
          label: r.label,
          botMessage: r.botMessage,
          description: r.description,
          required: r.required,
          choices: r.choices,
          rules: r.rules,
          validation: r.validation,
          errorMessage: r.errorMessage,
          targetField: r.targetField,
          upload: r.upload,
        })),
      );
    return copy!.id;
  });
  refresh('/admin/espace-client/questionnaires');
  return done('Questionnaire dupliqué (inactif, sans version publiée).', newId);
}

export async function deleteQuestionnaire(id: string): Promise<ActionResult> {
  const g = await guard('ec:questionnaires');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Questionnaire inconnu.');
  const [{ n }] = await db.select({ n: count() }).from(claims).where(eq(claims.questionnaireId, id));
  if (n > 0) return fail('Des déclarations utilisent ce questionnaire : désactivez-le plutôt que de le supprimer.');
  // Aucune déclaration ne référence ses versions : elles peuvent être supprimées avec lui.
  await db.transaction(async (tx) => {
    await tx.update(questionnaires).set({ currentVersionId: null }).where(eq(questionnaires.id, id));
    await tx.delete(questionnaireVersions).where(eq(questionnaireVersions.questionnaireId, id));
    await tx.delete(questionnaires).where(eq(questionnaires.id, id));
  });
  await ecLog('info', 'questionnaire', `Questionnaire supprimé par ${g.user.email}`, { data: { questionnaireId: id } });
  refresh('/admin/espace-client/questionnaires');
  return done('Questionnaire supprimé.');
}

/* ───────────── Associations (partenaire, produit, type de contrat, type de sinistre) ───────────── */

export async function addTarget(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:questionnaires');
  if ('error' in g) return g.error;
  const id = str(fd, 'questionnaireId');
  if (!isUuid(id)) return fail('Questionnaire inconnu.');
  const partnerId = str(fd, 'partnerId') || null;
  const productId = str(fd, 'productId') || null;
  if ((partnerId && !isUuid(partnerId)) || (productId && !isUuid(productId))) return fail('Sélection invalide.');
  const t = { partnerId, productId, contractType: str(fd, 'contractType').slice(0, 100) || null, claimType: str(fd, 'claimType').slice(0, 100) || null };
  if (!t.partnerId && !t.productId && !t.contractType && !t.claimType) return fail('Renseignez au moins un critère.');
  const [q] = await db.select({ targets: questionnaires.targets }).from(questionnaires).where(eq(questionnaires.id, id));
  if (!q) return fail('Questionnaire inconnu.');
  await db.update(questionnaires).set({ targets: [...q.targets, t].slice(0, 50), updatedAt: new Date() }).where(eq(questionnaires.id, id));
  refresh(page(id));
  return done('Association ajoutée.');
}

export async function removeTarget(id: string, index: number): Promise<ActionResult> {
  const g = await guard('ec:questionnaires');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Questionnaire inconnu.');
  const [q] = await db.select({ targets: questionnaires.targets }).from(questionnaires).where(eq(questionnaires.id, id));
  if (!q) return fail('Questionnaire inconnu.');
  await db.update(questionnaires).set({ targets: q.targets.filter((_, i) => i !== index), updatedAt: new Date() }).where(eq(questionnaires.id, id));
  refresh(page(id));
  return done('Association retirée.');
}

/* ───────────── Questions ───────────── */

function parseChoices(text: string) {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 100)
    .map((l) => {
      const i = l.indexOf('|');
      const value = (i < 0 ? l : l.slice(0, i)).trim().slice(0, 100);
      const label = (i < 0 ? l : l.slice(i + 1)).trim().slice(0, 300);
      return { value, label: label || value };
    })
    .filter((c) => c.value);
}

export async function saveQuestion(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:questionnaires');
  if ('error' in g) return g.error;
  const questionnaireId = str(fd, 'questionnaireId');
  const id = str(fd, 'id');
  if (!isUuid(questionnaireId) || (id && !isUuid(id))) return fail('Question inconnue.');
  const key = str(fd, 'key').toLowerCase();
  if (!/^[a-z0-9_]{1,60}$/.test(key)) return fail('Identifiant invalide : minuscules, chiffres et « _ » (60 caractères au plus).');
  const type = str(fd, 'type') as QuestionType;
  if (!QUESTION_TYPE_VALUES.includes(type)) return fail('Type de question invalide.');
  const label = str(fd, 'label').slice(0, 1000);
  if (!label) return fail('Libellé requis.');
  const [dup] = await db
    .select({ id: questionnaireQuestions.id })
    .from(questionnaireQuestions)
    .where(and(eq(questionnaireQuestions.questionnaireId, questionnaireId), eq(questionnaireQuestions.key, key)));
  if (dup && dup.id !== id) return fail('Cet identifiant est déjà utilisé dans ce questionnaire.');
  const targetField = str(fd, 'targetField');
  if (!CLAIM_TARGET_FIELDS.some((f) => f.value === targetField)) return fail('Champ alimenté invalide.');

  const validation: Record<string, unknown> = {};
  for (const k of ['minLength', 'maxLength', 'min', 'max', 'minSelections', 'maxSelections'] as const) {
    const n = optNum(fd, k);
    if (n !== undefined) validation[k] = n;
  }
  for (const k of ['pattern', 'minDate', 'maxDate'] as const) {
    const v = str(fd, k);
    if (v) validation[k] = v.slice(0, 300);
  }
  if (typeof validation.pattern === 'string') {
    try {
      new RegExp(validation.pattern);
    } catch {
      return fail('Expression régulière invalide.');
    }
  }
  const upload: Record<string, unknown> = {};
  const accept = all(fd, 'accept').filter((m) => (FILE_MIMES as readonly string[]).includes(m));
  if (accept.length) upload.accept = accept;
  const maxFiles = optNum(fd, 'maxFiles');
  if (maxFiles) upload.maxFiles = Math.max(1, Math.floor(maxFiles));
  const maxSizeMb = optNum(fd, 'maxSizeMb');
  if (maxSizeMb) upload.maxSizeMb = maxSizeMb;
  if (bool(fd, 'capture')) upload.capture = true;

  const values = {
    key,
    type,
    label,
    botMessage: str(fd, 'botMessage').slice(0, 2000) || null,
    description: str(fd, 'description').slice(0, 2000) || null,
    required: bool(fd, 'required'),
    choices: type === 'single_choice' || type === 'multiple_choice' ? parseChoices(str(fd, 'choices')) : [],
    validation,
    errorMessage: str(fd, 'errorMessage').slice(0, 500) || null,
    targetField: targetField || null,
    upload: type === 'file_upload' || type === 'image_upload' ? upload : {},
    updatedAt: new Date(),
  };
  if (id) {
    const [before] = await db.select().from(questionnaireQuestions).where(eq(questionnaireQuestions.id, id));
    if (!before || before.questionnaireId !== questionnaireId) return fail('Question inconnue.');
    await db.update(questionnaireQuestions).set(values).where(eq(questionnaireQuestions.id, id));
    // Une clé renommée est répercutée dans les règles qui la citent.
    if (before.key !== key) await renameKeyInRules(questionnaireId, before.key, key);
  } else {
    const [{ m }] = await db.select({ m: max(questionnaireQuestions.position) }).from(questionnaireQuestions).where(eq(questionnaireQuestions.questionnaireId, questionnaireId));
    await db.insert(questionnaireQuestions).values({ ...values, questionnaireId, position: (m ?? -1) + 1 });
  }
  await touch(questionnaireId);
  refresh(page(questionnaireId));
  return done(id ? 'Question enregistrée.' : 'Question ajoutée.');
}

async function renameKeyInRules(questionnaireId: string, from: string, to: string) {
  const rows = await db.select().from(questionnaireQuestions).where(eq(questionnaireQuestions.questionnaireId, questionnaireId));
  for (const r of rows) {
    const rules = r.rules as QuestionRule[];
    let changed = false;
    const next = rules.map((rule) => {
      const conditions = rule.when.conditions.map((c) => (c.source === 'answer' && c.field === from ? ((changed = true), { ...c, field: to }) : c));
      const target = rule.target === from ? ((changed = true), to) : rule.target;
      return { ...rule, target, when: { ...rule.when, conditions } };
    });
    if (changed) await db.update(questionnaireQuestions).set({ rules: next }).where(eq(questionnaireQuestions.id, r.id));
  }
}

async function touch(questionnaireId: string) {
  await db.update(questionnaires).set({ updatedAt: new Date() }).where(eq(questionnaires.id, questionnaireId));
}

export async function moveQuestion(id: string, direction: 'up' | 'down'): Promise<ActionResult> {
  const g = await guard('ec:questionnaires');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Question inconnue.');
  const [q] = await db.select().from(questionnaireQuestions).where(eq(questionnaireQuestions.id, id));
  if (!q) return fail('Question inconnue.');
  const [other] = await db
    .select()
    .from(questionnaireQuestions)
    .where(and(eq(questionnaireQuestions.questionnaireId, q.questionnaireId), direction === 'up' ? lt(questionnaireQuestions.position, q.position) : gt(questionnaireQuestions.position, q.position)))
    .orderBy(direction === 'up' ? desc(questionnaireQuestions.position) : asc(questionnaireQuestions.position))
    .limit(1);
  if (!other) return done('Position inchangée.');
  await db.transaction(async (tx) => {
    await tx.update(questionnaireQuestions).set({ position: other.position }).where(eq(questionnaireQuestions.id, q.id));
    await tx.update(questionnaireQuestions).set({ position: q.position }).where(eq(questionnaireQuestions.id, other.id));
  });
  await touch(q.questionnaireId);
  refresh(page(q.questionnaireId));
  return done('Ordre modifié.');
}

export async function deleteQuestion(id: string): Promise<ActionResult> {
  const g = await guard('ec:questionnaires');
  if ('error' in g) return g.error;
  if (!isUuid(id)) return fail('Question inconnue.');
  const [q] = await db.select().from(questionnaireQuestions).where(eq(questionnaireQuestions.id, id));
  if (!q) return fail('Question inconnue.');
  await db.delete(questionnaireQuestions).where(eq(questionnaireQuestions.id, id));
  await touch(q.questionnaireId);
  refresh(page(q.questionnaireId));
  return done('Question supprimée du brouillon (les versions publiées ne changent pas).');
}

/* ───────────── Règles conditionnelles ───────────── */

const OPS_WITHOUT_VALUE: ConditionOp[] = ['empty', 'not_empty', 'is_true', 'is_false'];

export async function addRule(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:questionnaires');
  if ('error' in g) return g.error;
  const questionId = str(fd, 'questionId');
  if (!isUuid(questionId)) return fail('Question inconnue.');
  const [q] = await db.select().from(questionnaireQuestions).where(eq(questionnaireQuestions.id, questionId));
  if (!q) return fail('Question inconnue.');
  const action = str(fd, 'action') as RuleAction;
  if (!RULE_ACTIONS.some((a) => a.value === action)) return fail('Action invalide.');
  const conditions: Condition[] = [];
  for (let i = 0; i < 4; i++) {
    const field = str(fd, `field_${i}`);
    if (!field) continue;
    const source = str(fd, `source_${i}`) as ConditionSource;
    const op = str(fd, `op_${i}`) as ConditionOp;
    if (!CONDITION_SOURCES.some((s) => s.value === source) || !CONDITION_OPS.some((o) => o.value === op)) return fail(`Condition ${i + 1} invalide.`);
    const raw = str(fd, `value_${i}`).slice(0, 500);
    const c: Condition = { source, field: field.slice(0, 100), op };
    if (!OPS_WITHOUT_VALUE.includes(op)) {
      if (op === 'in' || op === 'not_in') c.value = raw.split(',').map((s) => s.trim()).filter(Boolean);
      else if (['gt', 'gte', 'lt', 'lte'].includes(op) && raw !== '' && !Number.isNaN(Number(raw)) && !/^\d{4}-/.test(raw)) c.value = Number(raw);
      else c.value = raw;
    }
    conditions.push(c);
  }
  const rule: QuestionRule = { id: crypto.randomUUID(), action, when: { mode: str(fd, 'mode') === 'any' ? 'any' : 'all', conditions } };
  if (action === 'goto') {
    rule.target = str(fd, 'target');
    if (!rule.target) return fail('Choisissez la question vers laquelle passer.');
  }
  if (action === 'request_document') {
    rule.documentLabel = str(fd, 'documentLabel').slice(0, 300);
    if (!rule.documentLabel) return fail('Indiquez le justificatif demandé.');
  }
  if ((action === 'show' || action === 'hide' || action === 'require' || action === 'optional') && !conditions.length) return fail('Ajoutez au moins une condition.');
  await db.update(questionnaireQuestions).set({ rules: [...(q.rules as QuestionRule[]), rule], updatedAt: new Date() }).where(eq(questionnaireQuestions.id, q.id));
  await touch(q.questionnaireId);
  refresh(page(q.questionnaireId));
  return done('Règle ajoutée.');
}

export async function removeRule(questionId: string, ruleId: string): Promise<ActionResult> {
  const g = await guard('ec:questionnaires');
  if ('error' in g) return g.error;
  if (!isUuid(questionId)) return fail('Question inconnue.');
  const [q] = await db.select().from(questionnaireQuestions).where(eq(questionnaireQuestions.id, questionId));
  if (!q) return fail('Question inconnue.');
  await db
    .update(questionnaireQuestions)
    .set({ rules: (q.rules as QuestionRule[]).filter((r) => r.id !== ruleId), updatedAt: new Date() })
    .where(eq(questionnaireQuestions.id, q.id));
  await touch(q.questionnaireId);
  refresh(page(q.questionnaireId));
  return done('Règle supprimée.');
}

/* ───────────── Publication ───────────── */

export async function publishVersion(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('ec:questionnaires');
  if ('error' in g) return g.error;
  const id = str(fd, 'questionnaireId');
  if (!isUuid(id)) return fail('Questionnaire inconnu.');
  const draft = await loadDraftDefinition(id);
  if (!draft) return fail('Questionnaire inconnu.');
  const errors = checkDefinition(draft.def);
  if (errors.length) return fail('Publication impossible : corrigez les points suivants.', errors);
  const version = await db.transaction(async (tx) => {
    const [{ m }] = await tx.select({ m: max(questionnaireVersions.version) }).from(questionnaireVersions).where(eq(questionnaireVersions.questionnaireId, id));
    const [v] = await tx
      .insert(questionnaireVersions)
      .values({ questionnaireId: id, version: (m ?? 0) + 1, definition: draft.def as unknown as Record<string, unknown>, publishedById: g.user.id, note: str(fd, 'note').slice(0, 500) || null })
      .returning();
    await tx.update(questionnaires).set({ currentVersionId: v!.id, updatedAt: new Date() }).where(eq(questionnaires.id, id));
    return v!;
  });
  await ecLog('info', 'questionnaire', `Version ${version.version} de « ${draft.name} » publiée par ${g.user.email}`);
  refresh(page(id), '/admin/espace-client/questionnaires');
  return done(`Version ${version.version} publiée : elle s’applique aux nouvelles déclarations (les déclarations existantes conservent leur version).`);
}
