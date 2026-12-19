'use server';

import { and, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { mailContacts, mailCustomFields, mailListMembers, mailLists, mailMessages, mailSuppressions } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { CONSENT_VALUES, CONTACT_STATUS_VALUES, LOCKED_CONTACT_STATUSES } from '../config';
import { departmentFromPostalCode, MERGEABLE_FIELDS, normalizeCivility, normalizeNaf, normalizePhone, normalizePostalCode, normalizeSiren, normalizeSiret, normalizeWebsite } from '../mapping';
import { isValidEmail, normalizeEmail } from '../text';
import { linkContacts } from '../engine/imports';
import { suppressEmail } from '../engine/suppress';
import { mailAuditLog } from '../server';
import { all, bool, errMessage, guard, ids, opt, refresh, str, uuid } from './common';

const schema = z.object({
  email: z.string().max(254),
  consentStatus: z.enum(CONSENT_VALUES),
  status: z.enum(CONTACT_STATUS_VALUES),
  collectedAt: z.union([z.literal(''), z.iso.date()]),
});

export async function saveContactAction(id: string | null, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:contacts');
  if ('error' in g) return g.error;
  if (id && !uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const parsed = schema.safeParse({ email: str(fd, 'email'), consentStatus: str(fd, 'consentStatus') || 'unknown', status: str(fd, 'status') || 'active', collectedAt: str(fd, 'collectedAt') });
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join('.')} : ${i.message}`) };
  const p = parsed.data;
  const errors: string[] = [];
  const email = normalizeEmail(p.email);
  if (email && !isValidEmail(email)) errors.push('Adresse e-mail invalide.');
  if (p.consentStatus === 'opt_in' && !str(fd, 'consentProof')) errors.push('Un consentement explicite doit être accompagné de son justificatif (source, date, formulaire…).');
  const [current] = id ? await db.select().from(mailContacts).where(eq(mailContacts.id, id)) : [];
  if (id && !current) return { ok: false, message: 'Contact introuvable.' };
  if (email) {
    const [sup] = await db.select().from(mailSuppressions).where(eq(mailSuppressions.emailNormalized, email));
    // Une adresse exclue ne peut pas redevenir active tant qu'elle figure dans la liste d'exclusion.
    if (sup && p.status === 'active') errors.push('Cette adresse figure dans la liste d’exclusion : elle ne peut pas être active. Retirez-la d’abord de la liste d’exclusion (avec justification).');
    const [dup] = await db.select({ id: mailContacts.id }).from(mailContacts).where(id ? and(eq(mailContacts.emailNormalized, email), ne(mailContacts.id, id)) : eq(mailContacts.emailNormalized, email));
    if (dup) errors.push('Un autre contact utilise déjà cette adresse e-mail.');
  }
  if (current && LOCKED_CONTACT_STATUSES.includes(current.status) && p.status === 'active' && p.consentStatus !== 'opt_in') errors.push('Pour réactiver un contact désinscrit ou rejeté, un nouveau consentement explicite justifié est nécessaire.');
  if (errors.length) return { ok: false, errors };
  const customDefs = await db.select().from(mailCustomFields);
  const custom: Record<string, string> = { ...(current?.customFields ?? {}) };
  for (const d of customDefs) {
    const v = str(fd, `cf_${d.key}`);
    if (v) custom[d.key] = v.slice(0, 2000);
    else delete custom[d.key];
  }
  const postalCode = normalizePostalCode(str(fd, 'postalCode')) || null;
  const values = {
    civility: normalizeCivility(str(fd, 'civility')) || null,
    lastName: opt(fd, 'lastName'),
    firstName: opt(fd, 'firstName'),
    companyName: opt(fd, 'companyName'),
    commercialName: opt(fd, 'commercialName'),
    jobTitle: opt(fd, 'jobTitle'),
    email: str(fd, 'email') || null,
    emailNormalized: email,
    phone: normalizePhone(str(fd, 'phone')) || null,
    siren: normalizeSiren(str(fd, 'siren')) || normalizeSiret(str(fd, 'siret')).slice(0, 9) || null,
    siret: normalizeSiret(str(fd, 'siret')) || null,
    nafCode: str(fd, 'nafCode') ? normalizeNaf(str(fd, 'nafCode')) : null,
    activity: opt(fd, 'activity'),
    address: opt(fd, 'address'),
    postalCode,
    city: opt(fd, 'city'),
    department: opt(fd, 'department') ?? (postalCode ? departmentFromPostalCode(postalCode) || null : null),
    website: str(fd, 'website') ? normalizeWebsite(str(fd, 'website')) : null,
    source: opt(fd, 'source'),
    collectedAt: p.collectedAt || null,
    consentStatus: p.consentStatus,
    consentProof: opt(fd, 'consentProof'),
    consentAt: p.consentStatus === 'opt_in' ? (current?.consentStatus === 'opt_in' ? current.consentAt : new Date()) : null,
    status: email ? p.status : p.status === 'invalid' ? 'active' : p.status,
    tags: str(fd, 'tags')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 30),
    notes: str(fd, 'notes').slice(0, 10000),
    customFields: custom,
  };
  try {
    const contactId = await db.transaction(async (tx) => {
      let cid = id;
      if (cid) await tx.update(mailContacts).set({ ...values, updatedAt: new Date() }).where(eq(mailContacts.id, cid));
      else cid = (await tx.insert(mailContacts).values(values).returning({ id: mailContacts.id }))[0]!.id;
      if (fd.has('listsSubmitted')) {
        const manual = (await tx.select({ id: mailLists.id }).from(mailLists).where(eq(mailLists.kind, 'manual'))).map((l) => l.id);
        const wanted = all(fd, 'listIds').filter((l) => manual.includes(l));
        if (manual.length) await tx.delete(mailListMembers).where(and(eq(mailListMembers.contactId, cid), inArray(mailListMembers.listId, manual)));
        if (wanted.length) await tx.insert(mailListMembers).values(wanted.map((listId) => ({ listId, contactId: cid! }))).onConflictDoNothing();
      }
      return cid;
    });
    // Une opposition saisie manuellement est reportée dans la liste d'exclusion.
    if (email && (values.consentStatus === 'refused' || values.status === 'unsubscribed')) await suppressEmail(db, { email, reason: 'opposition', source: 'Fiche contact', contactId, userId: g.user.id });
    await linkContacts(db, [contactId]);
    refresh('/admin/emailing/contacts', `/admin/emailing/contacts/${contactId}`);
    return { ok: true, message: 'Contact enregistré.', id: id ? undefined : contactId };
  } catch (err) {
    return { ok: false, message: errMessage(err) };
  }
}

export async function bulkContactsAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const op = str(fd, 'op');
  const g = await guard('mail:contacts');
  if ('error' in g) return g.error;
  const selected = ids(fd);
  if (!selected.length) return { ok: false, message: 'Aucun contact sélectionné.' };
  const listIds = all(fd, 'listIds').filter((x) => uuid.safeParse(x).success);
  if (op === 'addToLists' || op === 'removeFromList') {
    if (!listIds.length) return { ok: false, message: 'Choisissez au moins une liste.' };
    const manual = (await db.select({ id: mailLists.id }).from(mailLists).where(and(inArray(mailLists.id, listIds), eq(mailLists.kind, 'manual')))).map((l) => l.id);
    if (!manual.length) return { ok: false, message: 'Les listes dynamiques se remplissent selon leurs critères : choisissez une liste manuelle.' };
    if (op === 'addToLists') {
      const rows = manual.flatMap((listId) => selected.map((contactId) => ({ listId, contactId })));
      for (let i = 0; i < rows.length; i += 1000) await db.insert(mailListMembers).values(rows.slice(i, i + 1000)).onConflictDoNothing();
    } else await db.delete(mailListMembers).where(and(inArray(mailListMembers.listId, manual), inArray(mailListMembers.contactId, selected)));
    refresh('/admin/emailing/contacts', '/admin/emailing/listes');
    return { ok: true, message: `${selected.length} contact(s) ${op === 'addToLists' ? 'ajouté(s) à' : 'retiré(s) de'} ${manual.length} liste(s).` };
  }
  if (op === 'exclude') {
    const g2 = await guard('mail:suppressions');
    if ('error' in g2) return g2.error;
    const rows = await db.select({ id: mailContacts.id, email: mailContacts.emailNormalized }).from(mailContacts).where(inArray(mailContacts.id, selected));
    for (const r of rows) if (r.email) await suppressEmail(db, { email: r.email, reason: 'manual', source: 'Exclusion groupée', contactId: r.id, userId: g.user.id });
    await mailAuditLog('contacts.exclude', g.user.id, null, { count: rows.length });
    refresh('/admin/emailing/contacts', '/admin/emailing/exclusions');
    return { ok: true, message: `${rows.filter((r) => r.email).length} adresse(s) ajoutée(s) à la liste d’exclusion.` };
  }
  if (op === 'delete') {
    if (!bool(fd, 'confirmDelete')) return { ok: false, message: 'Cochez la confirmation de suppression.' };
    await db.delete(mailContacts).where(inArray(mailContacts.id, selected));
    await mailAuditLog('contacts.delete', g.user.id, null, { count: selected.length });
    refresh('/admin/emailing/contacts');
    return { ok: true, message: `${selected.length} contact(s) supprimé(s). Les exclusions éventuelles sont conservées.` };
  }
  return { ok: false, message: 'Action inconnue.' };
}

export async function deleteContactAction(id: string): Promise<ActionResult> {
  const g = await guard('mail:contacts');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  await db.delete(mailContacts).where(eq(mailContacts.id, id));
  await mailAuditLog('contacts.delete', g.user.id, id);
  refresh('/admin/emailing/contacts');
  return { ok: true, message: 'Contact supprimé.' };
}

/** Fusion de doublons : la fiche principale est complétée, les autres sont supprimées. */
export async function mergeContactsAction(primaryId: string, otherIds: string[]): Promise<ActionResult> {
  const g = await guard('mail:contacts');
  if ('error' in g) return g.error;
  const others = otherIds.filter((x) => uuid.safeParse(x).success && x !== primaryId);
  if (!uuid.safeParse(primaryId).success || !others.length) return { ok: false, message: 'Sélection invalide.' };
  try {
    await db.transaction(async (tx) => {
      const [primary] = await tx.select().from(mailContacts).where(eq(mailContacts.id, primaryId));
      if (!primary) throw new Error('Contact principal introuvable.');
      const rest = await tx.select().from(mailContacts).where(inArray(mailContacts.id, others));
      const patch: Record<string, unknown> = {};
      const locked = [primary, ...rest].find((c) => LOCKED_CONTACT_STATUSES.includes(c.status));
      for (const o of rest) {
        for (const k of MERGEABLE_FIELDS) if (!primary[k] && !patch[k] && o[k]) patch[k] = o[k];
        if (!primary.emailNormalized && !patch.emailNormalized && o.emailNormalized) {
          patch.email = o.email;
          patch.emailNormalized = o.emailNormalized;
        }
      }
      patch.tags = [...new Set([primary, ...rest].flatMap((c) => c.tags))];
      patch.notes = [primary, ...rest].map((c) => c.notes).filter(Boolean).join('\n');
      patch.sentCount = [primary, ...rest].reduce((a, c) => a + c.sentCount, 0);
      // L'opposition la plus restrictive est conservée.
      if (locked) patch.status = locked.status;
      if ([primary, ...rest].some((c) => c.consentStatus === 'refused')) patch.consentStatus = 'refused';
      await tx.update(mailContacts).set({ emailNormalized: null }).where(inArray(mailContacts.id, others));
      const memberships = await tx.select().from(mailListMembers).where(inArray(mailListMembers.contactId, others));
      if (memberships.length) await tx.insert(mailListMembers).values(memberships.map((m) => ({ listId: m.listId, contactId: primaryId }))).onConflictDoNothing();
      await tx.update(mailMessages).set({ contactId: primaryId }).where(inArray(mailMessages.contactId, others));
      await tx.delete(mailContacts).where(inArray(mailContacts.id, others));
      await tx.update(mailContacts).set({ ...patch, updatedAt: new Date() }).where(eq(mailContacts.id, primaryId));
    });
    await mailAuditLog('contacts.merge', g.user.id, primaryId, { merged: others.length });
    refresh('/admin/emailing/contacts', `/admin/emailing/contacts/${primaryId}`, '/admin/emailing/contacts/doublons');
    return { ok: true, message: `${others.length} fiche(s) fusionnée(s).` };
  } catch (err) {
    return { ok: false, message: errMessage(err) };
  }
}
