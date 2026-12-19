'use server';

import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { mailCampaigns, mailMessages, mailProviders, mailTemplates, mailTemplateVersions } from '@/lib/db/schema';
import type { ActionResult } from '@/lib/admin/action-result';
import { htmlToText, sanitizeEmailHtml, variablesIn } from '../text';
import { CONTACT_FIELDS, SYSTEM_VARIABLES } from '../config';
import { sendTestEmail } from '../engine/test-send';
import { engineDeps, getMailSettings, loadProvider, mailAuditLog } from '../server';
import { errMessage, guard, refresh, str, uuid } from './common';
import { mailCustomFields } from '@/lib/db/schema';

const schema = z.object({
  name: z.string().trim().min(2, { error: 'Nom trop court.' }).max(150),
  description: z.string().trim().max(2000),
  subject: z.string().trim().min(1, { error: 'Objet obligatoire.' }).max(300),
  html: z.string().max(400_000),
  text: z.string().max(100_000),
  status: z.enum(['draft', 'active', 'inactive']),
});

async function unknownVariables(...texts: string[]) {
  const custom = (await db.select({ key: mailCustomFields.key }).from(mailCustomFields)).map((c) => c.key);
  const known = new Set([...CONTACT_FIELDS.flatMap((f) => (f.variable ? [f.variable] : [])), ...SYSTEM_VARIABLES.map((v) => v.key), ...custom]);
  return variablesIn(...texts).filter((v) => !known.has(v));
}

/** Enregistre le modèle ; toute modification du contenu crée une nouvelle version. */
export async function saveTemplateAction(id: string | null, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:templates');
  if ('error' in g) return g.error;
  if (id && !uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const parsed = schema.safeParse({ name: str(fd, 'name'), description: str(fd, 'description'), subject: str(fd, 'subject'), html: String(fd.get('html') ?? ''), text: String(fd.get('text') ?? ''), status: str(fd, 'status') || 'draft' });
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => i.message) };
  const p = parsed.data;
  const html = sanitizeEmailHtml(p.html);
  const text = p.text.trim() || htmlToText(html);
  if (p.status === 'active' && !html.trim() && !text.trim()) return { ok: false, message: 'Un modèle actif doit avoir un contenu.' };
  const unknown = await unknownVariables(p.subject, html, text);
  if (unknown.length) return { ok: false, message: `Variables inconnues : ${unknown.map((v) => `{{${v}}}`).join(', ')}. Créez le champ personnalisé correspondant ou corrigez le nom.` };
  try {
    const tid = await db.transaction(async (tx) => {
      const [cur] = id ? await tx.select().from(mailTemplates).where(eq(mailTemplates.id, id)) : [];
      if (id && !cur) throw new Error('Modèle introuvable.');
      const changed = !cur || cur.subject !== p.subject || cur.html !== html || cur.text !== text;
      const version = changed && (html || text) ? (cur?.currentVersion ?? 0) + 1 : (cur?.currentVersion ?? 0);
      const values = { name: p.name, description: p.description, subject: p.subject, html, text, status: p.status, currentVersion: version, updatedAt: new Date() };
      const tplId = cur ? cur.id : (await tx.insert(mailTemplates).values(values).returning({ id: mailTemplates.id }))[0]!.id;
      if (cur) await tx.update(mailTemplates).set(values).where(eq(mailTemplates.id, cur.id));
      if (version !== (cur?.currentVersion ?? 0)) await tx.insert(mailTemplateVersions).values({ templateId: tplId, version, subject: p.subject, html, text, createdById: g.user.id });
      return tplId;
    });
    refresh('/admin/emailing/modeles', `/admin/emailing/modeles/${tid}`);
    return { ok: true, message: 'Modèle enregistré. Les campagnes déjà lancées conservent leur version.', id: id ? undefined : tid };
  } catch (err) {
    return { ok: false, message: errMessage(err) };
  }
}

export async function duplicateTemplateAction(id: string): Promise<ActionResult> {
  const g = await guard('mail:templates');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const [t] = await db.select().from(mailTemplates).where(eq(mailTemplates.id, id));
  if (!t) return { ok: false, message: 'Modèle introuvable.' };
  const newId = await db.transaction(async (tx) => {
    const [n] = await tx.insert(mailTemplates).values({ name: `${t.name} (copie)`, description: t.description, subject: t.subject, html: t.html, text: t.text, status: 'draft', currentVersion: t.html || t.text ? 1 : 0 }).returning({ id: mailTemplates.id });
    if (t.html || t.text) await tx.insert(mailTemplateVersions).values({ templateId: n!.id, version: 1, subject: t.subject, html: t.html, text: t.text, createdById: g.user.id });
    return n!.id;
  });
  refresh('/admin/emailing/modeles');
  return { ok: true, message: 'Modèle dupliqué (brouillon).', id: newId };
}

export async function restoreTemplateVersionAction(templateId: string, version: number): Promise<ActionResult> {
  const g = await guard('mail:templates');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(templateId).success || !Number.isInteger(version)) return { ok: false, message: 'Paramètres invalides.' };
  const [v] = await db.select().from(mailTemplateVersions).where(and(eq(mailTemplateVersions.templateId, templateId), eq(mailTemplateVersions.version, version)));
  if (!v) return { ok: false, message: 'Version introuvable.' };
  await db.transaction(async (tx) => {
    const [t] = await tx.select().from(mailTemplates).where(eq(mailTemplates.id, templateId));
    const next = (t?.currentVersion ?? 0) + 1;
    await tx.insert(mailTemplateVersions).values({ templateId, version: next, subject: v.subject, html: v.html, text: v.text, createdById: g.user.id });
    await tx.update(mailTemplates).set({ subject: v.subject, html: v.html, text: v.text, currentVersion: next, updatedAt: new Date() }).where(eq(mailTemplates.id, templateId));
  });
  refresh(`/admin/emailing/modeles/${templateId}`);
  return { ok: true, message: `Version ${version} restaurée (nouvelle version créée).` };
}

export async function deleteTemplateAction(id: string): Promise<ActionResult> {
  const g = await guard('mail:templates');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Identifiant invalide.' };
  const versions = (await db.select({ id: mailTemplateVersions.id }).from(mailTemplateVersions).where(eq(mailTemplateVersions.templateId, id))).map((v) => v.id);
  const used = versions.length ? await db.select({ id: mailCampaigns.id }).from(mailCampaigns).where(inArray(mailCampaigns.templateVersionId, versions)).limit(1) : [];
  if (used.length) {
    await db.update(mailTemplates).set({ status: 'inactive', updatedAt: new Date() }).where(eq(mailTemplates.id, id));
    refresh('/admin/emailing/modeles');
    return { ok: true, message: 'Modèle utilisé par une campagne lancée : il a été désactivé (historique conservé).' };
  }
  await db.transaction(async (tx) => {
    if (versions.length) await tx.update(mailMessages).set({ templateVersionId: null }).where(inArray(mailMessages.templateVersionId, versions));
    await tx.delete(mailTemplates).where(eq(mailTemplates.id, id));
  });
  refresh('/admin/emailing/modeles');
  return { ok: true, message: 'Modèle supprimé.' };
}

/** Envoi de test : adresse autorisée, quota partagé, trace dans l'historique. */
export async function sendTemplateTestAction(templateId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const g = await guard('mail:templates');
  if ('error' in g) return g.error;
  if (!uuid.safeParse(templateId).success) return { ok: false, message: 'Identifiant invalide.' };
  const [t] = await db.select().from(mailTemplates).where(eq(mailTemplates.id, templateId));
  if (!t || t.currentVersion < 1) return { ok: false, message: 'Enregistrez le modèle avant de l’envoyer en test.' };
  const [version] = await db.select().from(mailTemplateVersions).where(eq(mailTemplateVersions.templateId, templateId)).orderBy(desc(mailTemplateVersions.version)).limit(1);
  const s = await getMailSettings();
  const providerKey = str(fd, 'provider') || s.activeProvider;
  const handle = await loadProvider(providerKey);
  const [prov] = await db.select().from(mailProviders).where(eq(mailProviders.key, providerKey));
  const deps = await engineDeps(30_000, 'test');
  const contactId = uuid.safeParse(str(fd, 'contactId')).success ? str(fd, 'contactId') : null;
  const r = await sendTestEmail(db, {
    version: version!,
    to: str(fd, 'to'),
    contactId,
    settings: s,
    handle,
    sender: { fromName: prov?.fromName ?? '', fromEmail: prov?.fromEmail ?? '', replyTo: prov?.replyTo ?? '' },
    unsubscribeUrl: deps.unsubscribeUrl,
    oneClickUrl: deps.oneClickUrl,
    quoteUrl: deps.quoteUrl,
  });
  await mailAuditLog('templates.test', g.user.id, templateId, { ok: r.ok, provider: providerKey });
  refresh('/admin/emailing/historique');
  return r;
}
