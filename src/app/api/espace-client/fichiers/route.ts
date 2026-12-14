import { NextResponse } from 'next/server';
import { and, count, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { clientFiles } from '@/lib/db/schema';
import { getCurrentClient } from '@/lib/espace-client/client-auth';
import { claimDefinition, engineContextFor, getOwnedClaim, loadAnswers } from '@/lib/espace-client/claims';
import { computeState } from '@/lib/espace-client/questionnaire/engine';
import { getEcSettings } from '@/lib/espace-client/server';
import { storeFile } from '@/lib/espace-client/storage';
import { checkUpload, effectiveRules } from '@/lib/espace-client/uploads';
import { rateLimit } from '@/lib/security/rate-limit';
import { formatBytes } from '@/lib/espace-client/config';

/**
 * Téléversement d'une pièce par le client connecté (requête multipart, progression côté
 * navigateur). Le format est vérifié sur le contenu réel du fichier, pas sur son extension.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const err = (message: string, status = 400) => NextResponse.json({ ok: false, error: message }, { status });

export async function POST(req: Request) {
  const me = await getCurrentClient();
  if (!me) return err('Session expirée : reconnectez-vous.', 401);
  if (!(await rateLimit(`ec-upload:${me.id}`, 120, 3600))) return err('Trop d’envois. Réessayez plus tard.', 429);
  const settings = await getEcSettings();
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > settings.uploads.maxSizeMb * 1024 * 1024 + 64 * 1024) return err(`Fichier trop lourd (${formatBytes(settings.uploads.maxSizeMb * 1024 * 1024)} maximum).`, 413);

  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return err('Envoi invalide.');
  }
  const file = fd.get('file');
  const claimId = String(fd.get('claimId') ?? '');
  const context = String(fd.get('context') ?? '');
  if (!(file instanceof File) || !z.uuid().safeParse(claimId).success) return err('Envoi invalide.');

  let claim;
  try {
    claim = await getOwnedClaim(me.id, claimId);
  } catch {
    return err('Déclaration introuvable.', 404);
  }

  let rules;
  let kind: 'claim_photo' | 'claim_document' | 'message_attachment';
  let questionKey: string | null = null;
  if (context === 'question') {
    if (claim.declarationState !== 'draft') return err('La déclaration est validée : utilisez les échanges pour ajouter un document.');
    const def = claimDefinition(claim);
    questionKey = String(fd.get('questionKey') ?? '');
    const q = def.questions.find((x) => x.key === questionKey);
    if (!q || (q.type !== 'file_upload' && q.type !== 'image_upload')) return err('Question introuvable.');
    const state = computeState(def, await loadAnswers(claim.id), await engineContextFor(claim));
    if (!state.path.includes(q.key)) return err('Cette question ne fait pas partie de votre parcours.');
    rules = effectiveRules(settings.uploads, q.upload, q.type === 'image_upload');
    const [{ n }] = await db.select({ n: count() }).from(clientFiles).where(and(eq(clientFiles.claimId, claim.id), eq(clientFiles.questionKey, q.key), isNull(clientFiles.deletedAt)));
    if (n >= rules.maxFiles) return err(`Nombre maximal de fichiers atteint (${rules.maxFiles}).`);
    kind = q.type === 'image_upload' ? 'claim_photo' : 'claim_document';
  } else if (context === 'reply') {
    if (claim.declarationState !== 'validated') return err('Les échanges sont disponibles après validation de la déclaration.');
    rules = effectiveRules(settings.uploads, null, false);
    kind = 'message_attachment';
  } else return err('Envoi invalide.');

  if (file.size > rules.maxBytes) return err(`Fichier trop lourd (${formatBytes(rules.maxBytes)} maximum).`, 413);
  const buf = Buffer.from(await file.arrayBuffer());
  const check = checkUpload(buf, file.name || 'fichier', rules);
  if (!check.ok) return err(check.error);

  const row = await storeFile(
    {
      kind,
      clientId: me.id,
      companyId: claim.companyId,
      contractId: claim.contractId,
      claimId: claim.id,
      questionKey,
      title: null,
      filename: check.filename,
      contentType: check.mime,
      uploadedBy: 'client',
      visibleToClient: true,
    },
    buf,
  );
  return NextResponse.json({ ok: true, file: { id: row.id, filename: row.filename, contentType: row.contentType, size: row.size } });
}
