import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentClient } from '@/lib/espace-client/client-auth';
import { getEcSettings } from '@/lib/espace-client/server';
import { storeFile } from '@/lib/espace-client/storage';
import { checkUpload, effectiveRules } from '@/lib/espace-client/uploads';
import { formatBytes } from '@/lib/espace-client/config';
import { rateLimit } from '@/lib/security/rate-limit';
import { isSameOrigin } from '@/lib/security/same-origin';
import { ownConversation, requestTrace, resolveActor } from '@/lib/assistance/access';
import { handleAction, handleUserMessage } from '@/lib/assistance/engine';
import { conversationView, jsonError } from '@/lib/assistance/view';

/**
 * Pièce jointe envoyée dans une conversation : clients authentifiés uniquement, mêmes règles de
 * format et de taille que l'espace client (contenu réel du fichier vérifié).
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request, ctx: RouteContext<'/api/assistance/[id]/fichiers'>) {
  if (!isSameOrigin(req)) return jsonError('Origine refusée.', 403);
  const { id } = await ctx.params;
  const me = await getCurrentClient();
  if (!me || !z.uuid().safeParse(id).success) return jsonError('Session expirée : reconnectez-vous.', 401);
  const actor = await resolveActor('client');
  const conv = actor ? await ownConversation(actor, id) : null;
  if (!conv) return jsonError('Conversation introuvable.', 404);
  if (conv.state === 'closed' || conv.state === 'archived') return jsonError('Conversation clôturée.');
  if (!(await rateLimit(`chat-upload:${me.id}`, 60, 3600))) return jsonError('Trop d’envois. Réessayez plus tard.', 429);

  const settings = await getEcSettings();
  const rules = effectiveRules(settings.uploads, null, false);
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > rules.maxBytes + 64 * 1024) return jsonError(`Fichier trop lourd (${formatBytes(rules.maxBytes)} maximum).`, 413);
  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return jsonError('Envoi invalide.');
  }
  const file = fd.get('file');
  if (!(file instanceof File)) return jsonError('Envoi invalide.');
  if (file.size > rules.maxBytes) return jsonError(`Fichier trop lourd (${formatBytes(rules.maxBytes)} maximum).`, 413);
  const buf = Buffer.from(await file.arrayBuffer());
  const check = checkUpload(buf, file.name || 'fichier', rules);
  if (!check.ok) return jsonError(check.error);

  const row = await storeFile(
    { kind: 'message_attachment', clientId: me.id, companyId: null, contractId: null, claimId: null, questionKey: null, title: 'Pièce jointe (assistance)', filename: check.filename, contentType: check.mime, uploadedBy: 'client', visibleToClient: true },
    buf,
  );
  await handleUserMessage(conv, `Pièce jointe : ${row.filename}`, { fileId: row.id, trace: { ...(await requestTrace()) } });
  await handleAction(conv, { type: 'files', count: 1 });
  const fresh = (await ownConversation(actor!, conv.id))!;
  return NextResponse.json({ ok: true, conversation: await conversationView(fresh) });
}
