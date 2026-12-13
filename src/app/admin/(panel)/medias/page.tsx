import { desc } from 'drizzle-orm';
import { db } from '@/lib/db';
import { media } from '@/lib/db/schema';
import { requireUser } from '@/lib/auth/session';
import { deleteMediaAction, updateMediaAltAction, uploadMediaAction } from '@/lib/admin/media-actions';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { Card, Empty, PageHeader } from '@/components/admin/ui';

export default async function MediaPage() {
  await requireUser('media:write');
  const items = await db.select().from(media).orderBy(desc(media.createdAt));
  const configured = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
  return (
    <>
      <PageHeader title="Médias" description="Images et documents stockés sur Vercel Blob (stockage persistant). JPEG, PNG, WebP, AVIF, GIF ou PDF, 4 Mo maximum." />
      {!configured && (
        <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Stockage non configuré : ajoutez un Blob Store au projet Vercel puis la variable <code>BLOB_READ_WRITE_TOKEN</code> (voir README).
        </p>
      )}
      <Card title="Téléverser" className="mb-5">
        <ActionForm action={uploadMediaAction} submitLabel="Téléverser" inlineSubmit resetOnSuccess submitClassName="btn btn-sm">
          <div className="mb-3 grid gap-3 sm:grid-cols-2">
            <label className="grid text-sm font-semibold">
              Fichier
              <input type="file" name="file" required accept="image/jpeg,image/png,image/webp,image/avif,image/gif,application/pdf" className="mt-1 text-sm" />
            </label>
            <label className="grid text-sm font-semibold">
              Texte alternatif (description de l’image)
              <input name="alt" maxLength={300} className="field-input mt-1 min-h-10 py-2 text-sm" />
            </label>
          </div>
        </ActionForm>
      </Card>
      {items.length === 0 ? (
        <Empty>Aucun média.</Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((m) => (
            <li key={m.id} className="overflow-hidden rounded-2xl border border-line bg-white">
              {m.contentType.startsWith('image/') ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={m.url} alt={m.alt} className="aspect-[4/3] w-full bg-mist object-cover" loading="lazy" />
              ) : (
                <div className="grid aspect-[4/3] place-items-center bg-mist font-bold text-muted">PDF</div>
              )}
              <div className="grid gap-2 p-3 text-sm">
                <input readOnly value={m.url} aria-label="Adresse du fichier" className="field-input min-h-9 py-1.5 font-mono text-xs" />
                <ActionForm action={updateMediaAltAction} submitLabel="Enregistrer le texte alternatif" inlineSubmit submitClassName="btn-secondary btn-sm min-h-9">
                  <input type="hidden" name="id" value={m.id} />
                  <input name="alt" defaultValue={m.alt} placeholder="Texte alternatif" aria-label="Texte alternatif" className="field-input mb-2 min-h-9 py-1.5 text-sm" />
                </ActionForm>
                <div className="flex items-center justify-between text-xs text-muted">
                  <span>{Math.round(m.size / 1024)} Ko</span>
                  <DangerButton action={deleteMediaAction.bind(null, m.id)} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
