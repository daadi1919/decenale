'use client';

import { useRef, useState } from 'react';
import { listMediaAction, uploadMediaAction } from '@/lib/admin/media-actions';

interface MediaItem {
  id: string;
  url: string;
  alt: string;
  contentType: string;
}

export function MediaPicker({ onSelect }: { onSelect: (url: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<MediaItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const open = async () => {
    dialog.current?.showModal();
    setError(null);
    const res = await listMediaAction();
    if ('error' in res) setError(res.error);
    else setItems(res.items.filter((m) => m.contentType.startsWith('image/')));
  };

  const upload = async (file: File) => {
    setUploading(true);
    setError(null);
    const fd = new FormData();
    fd.set('file', file);
    fd.set('alt', '');
    const res = await uploadMediaAction({ ok: false }, fd);
    setUploading(false);
    if (!res.ok) return setError(res.message ?? 'Téléversement impossible.');
    const list = await listMediaAction();
    if (!('error' in list)) setItems(list.items.filter((m) => m.contentType.startsWith('image/')));
  };

  return (
    <>
      <button type="button" onClick={open} className="btn-secondary btn-sm whitespace-nowrap">
        Médiathèque
      </button>
      <dialog ref={dialog} className="m-auto w-[min(860px,calc(100%-24px))] rounded-2xl p-0 backdrop:bg-black/40" onClick={(e) => e.target === dialog.current && dialog.current?.close()}>
        <div className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-black">Choisir une image</h2>
            <div className="flex items-center gap-2">
              <label className="btn-secondary btn-sm cursor-pointer">
                {uploading ? 'Envoi…' : 'Téléverser'}
                <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif" className="sr-only" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              </label>
              <button type="button" className="btn-secondary btn-sm" onClick={() => dialog.current?.close()}>
                Fermer
              </button>
            </div>
          </div>
          {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-err">{error}</p>}
          {items === null ? (
            <p className="text-muted">Chargement…</p>
          ) : items.length === 0 ? (
            <p className="text-muted">Aucune image. Téléversez-en une.</p>
          ) : (
            <ul className="grid max-h-[60vh] grid-cols-2 gap-3 overflow-auto sm:grid-cols-4">
              {items.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className="block w-full cursor-pointer overflow-hidden rounded-xl border-2 border-line hover:border-brand"
                    onClick={() => {
                      onSelect(m.url);
                      dialog.current?.close();
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={m.url} alt={m.alt} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </dialog>
    </>
  );
}
