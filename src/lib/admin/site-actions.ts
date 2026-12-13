'use server';

import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { formDefinitions, navMenus, settings } from '@/lib/db/schema';
import { assertPermission, AuthError } from '@/lib/auth/session';
import { invalidateContent } from '@/lib/cache';
import { settingsSchemas, type SettingsKey } from '@/lib/settings/definitions';
import { AUTOFILL_KEYS, CORE_MAPPINGS, FIELD_TYPES, type FormStep } from '@/lib/forms/types';
import { checkFormDefinition } from '@/lib/forms/validation';
import { isSafeHref } from '@/lib/security/safe-href';
import type { ActionResult } from './action-result';

const deny = (e: unknown): ActionResult => ({ ok: false, message: e instanceof AuthError ? e.message : 'Non autorisé.' });
const readPayload = (fd: FormData) => {
  try {
    return JSON.parse(String(fd.get('payload') ?? '{}')) as unknown;
  } catch {
    return null;
  }
};

/* ───────── Paramètres ───────── */

export async function saveSettingsAction(key: SettingsKey, _: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    await assertPermission('settings:write');
  } catch (e) {
    return deny(e);
  }
  if (!Object.hasOwn(settingsSchemas, key)) return { ok: false, message: 'Groupe inconnu.' };
  const raw = readPayload(formData);
  if (!raw || typeof raw !== 'object') return { ok: false, message: 'Données illisibles.' };
  const value = settingsSchemas[key].parse(raw) as Record<string, unknown>;
  for (const [k, v] of Object.entries(value)) {
    if (/(Href|Url)$/.test(k) && typeof v === 'string' && !isSafeHref(v)) return { ok: false, message: `Lien invalide : ${k}.` };
  }
  await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
  invalidateContent();
  return { ok: true, message: 'Paramètres enregistrés.' };
}

/* ───────── Menus ───────── */

const navItem = z.object({
  label: z.string().trim().min(1, { error: 'Chaque lien doit avoir un libellé.' }).max(80),
  href: z.string().trim().max(500).refine(isSafeHref, { error: 'Lien invalide (utilisez /chemin ou https://…).' }).catch(''),
});
const menuSchemas = {
  header: z.object({ items: z.array(navItem).max(12) }),
  footer: z.object({ items: z.array(navItem.extend({ href: z.string().catch(''), children: z.array(navItem).max(20).catch([]) })).max(6) }),
};

export async function saveMenuAction(key: 'header' | 'footer', _: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    await assertPermission('content:write');
  } catch (e) {
    return deny(e);
  }
  const schema = menuSchemas[key];
  if (!schema) return { ok: false, message: 'Menu inconnu.' };
  const parsed = schema.safeParse(readPayload(formData));
  if (!parsed.success) return { ok: false, message: 'Vérifiez les liens.', errors: [...new Set(parsed.error.issues.map((i) => i.message))] };
  await db
    .insert(navMenus)
    .values({ key, items: parsed.data.items })
    .onConflictDoUpdate({ target: navMenus.key, set: { items: parsed.data.items, updatedAt: new Date() } });
  invalidateContent();
  return { ok: true, message: 'Menu enregistré.' };
}

/* ───────── Formulaires ───────── */

const fieldSchema = z.object({
  key: z.string().trim().max(41),
  label: z.string().trim().min(1, { error: 'Chaque champ doit avoir un libellé.' }).max(300),
  type: z.enum(FIELD_TYPES, { error: 'Type de champ invalide.' }),
  required: z.boolean().optional(),
  placeholder: z.string().max(200).optional(),
  help: z.string().max(500).optional(),
  options: z.array(z.string().trim().max(200)).max(60).optional(),
  width: z.enum(['full', 'half']).optional().catch('full'),
  mapTo: z.enum([...CORE_MAPPINGS, '']).optional().catch(''),
  autofill: z.enum([...AUTOFILL_KEYS, '']).optional().catch(''),
  allowNone: z.boolean().optional(),
  min: z.number().optional().catch(undefined),
  max: z.number().optional().catch(undefined),
});
const stepSchema = z.object({
  id: z.string().trim().regex(/^[a-z0-9-]{1,40}$/, { error: 'Identifiant d’étape : minuscules, chiffres, tirets.' }),
  title: z.string().trim().min(1, { error: 'Chaque étape doit avoir un libellé court.' }).max(40),
  legend: z.string().trim().min(1, { error: 'Chaque étape doit avoir un titre.' }).max(120),
  intro: z.string().trim().max(500).optional(),
  fields: z.array(fieldSchema).max(40),
});
const formSchema = z.object({
  name: z.string().trim().min(1).max(120),
  submitLabel: z.string().trim().min(1).max(60),
  successTitle: z.string().trim().min(1).max(120),
  successMessage: z.string().trim().max(1000).catch(''),
  consentText: z.string().trim().max(2000).catch(''),
  active: z.boolean().catch(true),
  steps: z.array(stepSchema).min(1).max(8),
});

export async function saveFormAction(key: string, _: ActionResult, formData: FormData): Promise<ActionResult> {
  try {
    await assertPermission('forms:write');
  } catch (e) {
    return deny(e);
  }
  const parsed = formSchema.safeParse(readPayload(formData));
  if (!parsed.success) return { ok: false, message: 'Vérifiez le formulaire.', errors: [...new Set(parsed.error.issues.map((i) => `${i.path.join(' › ')} : ${i.message}`))] };
  const steps = parsed.data.steps.map((s) => ({
    ...s,
    fields: s.fields.map((f) => ({ ...f, options: (f.options ?? []).filter(Boolean) })),
  })) as FormStep[];
  const problems = checkFormDefinition(steps);
  if (problems.length) return { ok: false, message: 'Formulaire incohérent.', errors: problems };
  const res = await db.update(formDefinitions).set({ ...parsed.data, steps, updatedAt: new Date() }).where(eq(formDefinitions.key, key)).returning({ key: formDefinitions.key });
  if (!res.length) return { ok: false, message: 'Formulaire introuvable.' };
  invalidateContent();
  return { ok: true, message: 'Formulaire enregistré. Les nouvelles demandes utiliseront cette version.' };
}
