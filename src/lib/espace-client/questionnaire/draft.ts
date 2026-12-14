import 'server-only';
/** Assemble la définition « brouillon » d'un questionnaire à partir de ses questions en cours d'édition. */
import { asc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { questionnaireQuestions, questionnaires } from '@/lib/db/schema';
import type { ClaimTargetField, QuestionDef, QuestionnaireDefinition, QuestionRule, QuestionType, QuestionValidation, UploadSettings } from './types';

export async function loadDraftDefinition(questionnaireId: string): Promise<{ def: QuestionnaireDefinition; name: string } | null> {
  const [q] = await db.select().from(questionnaires).where(eq(questionnaires.id, questionnaireId));
  if (!q) return null;
  const rows = await db.select().from(questionnaireQuestions).where(eq(questionnaireQuestions.questionnaireId, questionnaireId)).orderBy(asc(questionnaireQuestions.position));
  const settings = (q.draftSettings ?? {}) as { introMessage?: string; endMessage?: string };
  const questions: QuestionDef[] = rows.map((r) => {
    const d: QuestionDef = { key: r.key, type: r.type as QuestionType, label: r.label, required: r.required };
    if (r.botMessage) d.botMessage = r.botMessage;
    if (r.description) d.description = r.description;
    if (r.choices.length) d.choices = r.choices;
    if (r.rules.length) d.rules = r.rules as QuestionRule[];
    if (Object.keys(r.validation).length) d.validation = r.validation as QuestionValidation;
    if (r.errorMessage) d.errorMessage = r.errorMessage;
    if (r.targetField) d.targetField = r.targetField as ClaimTargetField;
    if (Object.keys(r.upload).length) d.upload = r.upload as UploadSettings;
    return d;
  });
  const def: QuestionnaireDefinition = { questions };
  if (settings.introMessage) def.introMessage = settings.introMessage;
  if (settings.endMessage) def.endMessage = settings.endMessage;
  return { def, name: q.name };
}
