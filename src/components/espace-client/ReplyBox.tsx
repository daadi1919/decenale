'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { replyOnClaim } from '@/lib/espace-client/actions/client';
import type { ActionResult } from '@/lib/admin/action-result';
import { Feedback, FileChip, Uploader, type UploadedFile, type UploadLimits } from './forms';

/** Réponse du client sur un dossier validé : message, pièces jointes, réponse à une demande de document. */
export function ReplyBox({ claimId, limits, requests, defaultRequestId }: { claimId: string; limits: UploadLimits; requests: { id: string; title: string }[]; defaultRequestId?: string }) {
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [state, action, pending] = useActionState<ActionResult, FormData>(replyOnClaim, { ok: false });
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) {
      ref.current?.reset();
      setFiles([]);
    }
  }, [state]);
  return (
    <form ref={ref} action={action} className="rounded-2xl border border-line bg-white p-4">
      <input type="hidden" name="claimId" value={claimId} />
      {files.map((f) => (
        <input key={f.id} type="hidden" name="fileId" value={f.id} />
      ))}
      {requests.length > 0 && (
        <>
          <label htmlFor="documentRequestId" className="field-label mt-0">
            Répondre à une demande de document (facultatif)
          </label>
          <select id="documentRequestId" name="documentRequestId" className="field-input" defaultValue={defaultRequestId ?? ''}>
            <option value="">Aucune</option>
            {requests.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
        </>
      )}
      <label htmlFor="body" className="field-label">
        Votre message
      </label>
      <textarea id="body" name="body" className="field-input min-h-28" maxLength={10000} />
      <div className="mt-3 space-y-2">
        {files.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {files.map((f) => (
              <FileChip key={f.id} file={f} onRemove={() => setFiles((fs) => fs.filter((x) => x.id !== f.id))} />
            ))}
          </div>
        )}
        <Uploader claimId={claimId} context="reply" limits={limits} count={files.length} onUploaded={(f) => setFiles((fs) => [...fs, f])} />
      </div>
      <button type="submit" className="btn mt-4" disabled={pending}>
        {pending ? 'Envoi…' : 'Envoyer'}
      </button>
      <Feedback result={state} />
    </form>
  );
}
