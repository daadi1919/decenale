import 'server-only';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { and, eq, gt, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { formDefinitions, leadEvents, leads, type FormDefinition } from '@/lib/db/schema';
import { captureStepIndex, type CoreMapping, type FormStep } from '@/lib/forms/types';
import { flattenErrors, stepsSchema, type ValidationContext } from '@/lib/forms/validation';
import { onlyDigits } from '@/lib/forms/siren';
import { getProducts, getTradeCatalog } from '@/lib/content/queries';

export class LeadValidationError extends Error {
  constructor(public fieldErrors: Record<string, string>) {
    super('Validation');
  }
}

const COMPLEMENT_TTL_MS = 2 * 3600 * 1000;
const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function makeReference(date = new Date()) {
  let code = '';
  for (let i = 0; i < 6; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return `MD-${date.getFullYear()}-${code}`;
}

export async function getValidationContext(): Promise<ValidationContext> {
  const [catalog, products] = await Promise.all([getTradeCatalog(), getProducts()]);
  return { trades: catalog.trades.map((t) => t.name), products: products.map((p) => p.name) };
}

export async function getActiveForm(key: string): Promise<FormDefinition | null> {
  const [row] = await db
    .select()
    .from(formDefinitions)
    .where(and(eq(formDefinitions.key, key), eq(formDefinitions.active, true)));
  return row ?? null;
}

/** Extrait les colonnes « cœur » à partir des champs rattachés (mapTo). */
export function extractCore(steps: FormStep[], data: Record<string, unknown>) {
  const core: Partial<Record<CoreMapping | 'siret', string>> = {};
  for (const f of steps.flatMap((s) => s.fields)) {
    if (!f.mapTo) continue;
    const v = data[f.key];
    if (v === undefined || v === null || v === '') continue;
    const str = Array.isArray(v) ? v.join(', ') : String(v);
    if (f.mapTo === 'siren') {
      const digits = onlyDigits(str);
      core.siren = digits.slice(0, 9);
      if (digits.length === 14) core.siret = digits;
    } else {
      core[f.mapTo] = str.slice(0, 300);
    }
  }
  return core;
}

export async function createLead(input: {
  form: FormDefinition;
  values: Record<string, unknown>;
  source: Record<string, string>;
  ipHash: string | null;
}) {
  const { form } = input;
  const capture = captureStepIndex(form.steps);
  const requiredSteps = form.steps.slice(0, capture + 1);
  const ctx = await getValidationContext();
  const parsed = stepsSchema(requiredSteps, ctx).safeParse(input.values);
  if (!parsed.success) throw new LeadValidationError(flattenErrors(parsed.error));
  const data = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined));
  const core = extractCore(requiredSteps, data);
  const hasComplement = capture < form.steps.length - 1;
  const token = hasComplement ? randomBytes(24).toString('base64url') : null;

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const lead = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(leads)
          .values({
            reference: makeReference(),
            type: form.type,
            formKey: form.key,
            ...core,
            data,
            formSnapshot: form.steps,
            consentText: form.consentText,
            consentAt: new Date(),
            source: input.source,
            ipHash: input.ipHash,
            complementTokenHash: token ? sha256(token) : null,
            complementExpiresAt: token ? new Date(Date.now() + COMPLEMENT_TTL_MS) : null,
            completedAt: hasComplement ? null : new Date(),
          })
          .returning({ id: leads.id, reference: leads.reference, type: leads.type, companyName: leads.companyName, primaryTrade: leads.primaryTrade });
        await tx.insert(leadEvents).values({ leadId: row!.id, type: 'created', toStatus: 'new' });
        return row!;
      });
      return { lead, complementToken: token };
    } catch (err) {
      // Collision de référence (très improbable) : on réessaie.
      if (String((err as { code?: string }).code) === '23505' && attempt < 4) continue;
      throw err;
    }
  }
  throw new Error('Référence indisponible');
}

export async function completeLead(token: string, values: Record<string, unknown>) {
  const [lead] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.complementTokenHash, sha256(token)), gt(leads.complementExpiresAt, new Date())));
  if (!lead) return null;
  const steps = lead.formSnapshot ?? [];
  const capture = captureStepIndex(steps);
  const rest = steps.slice(capture + 1);
  const ctx = await getValidationContext();
  const parsed = stepsSchema(rest, ctx).safeParse(values);
  if (!parsed.success) throw new LeadValidationError(flattenErrors(parsed.error));
  const extra = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined));
  const core = extractCore(rest, extra);
  await db.transaction(async (tx) => {
    await tx
      .update(leads)
      .set({
        ...core,
        data: sql`${leads.data} || ${JSON.stringify(extra)}::jsonb`,
        completedAt: new Date(),
        complementTokenHash: null,
        complementExpiresAt: null,
        lastActivityAt: new Date(),
      })
      .where(eq(leads.id, lead.id));
    await tx.insert(leadEvents).values({ leadId: lead.id, type: 'completed' });
  });
  return { reference: lead.reference };
}

/** Effacement des données personnelles en conservant la statistique (droit à l'effacement, durée de conservation). */
export function anonymizedValues() {
  return {
    companyName: null,
    siren: null,
    siret: null,
    firstName: null,
    lastName: null,
    email: null,
    phone: null,
    postalCode: null,
    data: {},
    formSnapshot: null,
    source: {},
    ipHash: null,
    complementTokenHash: null,
    complementExpiresAt: null,
    anonymizedAt: new Date(),
  };
}
