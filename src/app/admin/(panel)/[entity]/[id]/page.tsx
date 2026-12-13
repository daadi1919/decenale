import Link from 'next/link';
import { notFound } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/auth/session';
import { getEntity } from '@/lib/admin/entities';
import { deleteEntityAction, saveEntityAction } from '@/lib/admin/entity-actions';
import { ActionForm, DangerButton } from '@/components/admin/ActionForm';
import { JsonField } from '@/components/admin/SchemaEditor';
import { PageHeader } from '@/components/admin/ui';

export default async function EntityEditPage(props: PageProps<'/admin/[entity]/[id]'>) {
  const { entity, id } = await props.params;
  const cfg = getEntity(entity);
  if (!cfg) notFound();
  await requireUser(cfg.permission);

  const isNew = id === 'nouveau';
  if (!isNew && !z.uuid().safeParse(id).success) notFound();
  const table = cfg.table as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const row = isNew ? null : ((await db.select().from(table).where(eq(table.id, id)))[0] ?? null);
  if (!isNew && !row) notFound();

  const fields = await cfg.fields(row);
  const initial = row ? (cfg.toEditor ? cfg.toEditor(row) : row) : cfg.defaults;
  const plain = JSON.parse(JSON.stringify(initial));
  const publicPath = row && cfg.publicPath ? cfg.publicPath(row) : null;
  const title = row ? String(row.title ?? row.name ?? row.question ?? row.authorName ?? row.source ?? cfg.singular) : `Nouveau : ${cfg.singular}`;

  return (
    <>
      <PageHeader
        title={title}
        back={{ href: `/admin/${cfg.key}`, label: cfg.label }}
        actions={
          <>
            {publicPath && row?.status !== 'draft' && (
              <Link href={publicPath} target="_blank" className="btn-secondary btn-sm">Voir en ligne ↗</Link>
            )}
            {row && <DangerButton action={deleteEntityAction.bind(null, cfg.key, row.id)} />}
          </>
        }
      />
      <ActionForm action={saveEntityAction.bind(null, cfg.key, row?.id ?? null)} redirectTo={isNew ? `/admin/${cfg.key}` : undefined} submitLabel={isNew ? 'Créer' : 'Enregistrer'}>
        <div className="rounded-2xl border border-line bg-white p-5 sm:p-6">
          <JsonField name="payload" fields={fields} initial={plain} />
        </div>
      </ActionForm>
    </>
  );
}
