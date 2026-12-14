import { notFound } from 'next/navigation';
import { inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { nafCodes, nafNomenclatures } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { requireVeille } from '@/lib/veille/server';
import { getGroup, listWatchedNaf } from '@/lib/veille/queries';
import { saveGroupAction } from '@/lib/veille/actions/groups';
import { ActionForm } from '@/components/admin/ActionForm';
import { Card, PageHeader } from '@/components/admin/ui';

export default async function GroupPage(props: PageProps<'/admin/veille/groupes/[id]'>) {
  await requireVeille('veille:groups');
  const { id } = await props.params;
  const isNew = id === 'nouveau';
  const data = isNew ? null : await getGroup(id);
  if (!isNew && !data) notFound();
  const watched = await listWatchedNaf();
  // Codes du groupe qui ne seraient plus surveillés : affichés pour ne pas être perdus.
  const extraIds = (data?.codeIds ?? []).filter((cid) => !watched.some((w) => w.codeId === cid));
  const extra = extraIds.length
    ? await db.select({ codeId: nafCodes.id, code: nafCodes.code, label: nafCodes.label, nomenclatureLabel: nafNomenclatures.label }).from(nafCodes).innerJoin(nafNomenclatures, eq(nafNomenclatures.id, nafCodes.nomenclatureId)).where(inArray(nafCodes.id, extraIds))
    : [];
  const options = [...watched.map((w) => ({ codeId: w.codeId, code: w.code, label: w.label, nomenclatureLabel: w.nomenclatureLabel })), ...extra];

  return (
    <>
      <PageHeader title={isNew ? 'Nouveau groupe' : data!.group.name} back={{ href: '/admin/veille/groupes', label: 'Groupes' }} />
      <ActionForm action={saveGroupAction.bind(null, isNew ? null : id)} redirectTo={isNew ? '/admin/veille/groupes' : undefined} className="grid gap-6">
        <Card>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1">
              <span className="field-label">Nom</span>
              <input name="name" required maxLength={120} defaultValue={data?.group.name} className="field-input" />
            </label>
            <label className="flex items-center gap-2 self-end pb-3 text-sm font-semibold">
              <input type="checkbox" name="active" defaultChecked={data ? data.group.active : true} /> Groupe actif
            </label>
            <label className="grid gap-1 sm:col-span-2">
              <span className="field-label">Description</span>
              <textarea name="description" rows={2} defaultValue={data?.group.description} className="field-input" />
            </label>
          </div>
        </Card>
        <Card title="Codes NAF du groupe">
          {options.length === 0 ? (
            <p className="text-sm text-muted">Aucun code surveillé : ajoutez d’abord des codes dans « Codes NAF ».</p>
          ) : (
            <div className="grid gap-1 text-sm sm:grid-cols-2">
              {options.map((o) => (
                <label key={o.codeId} className="flex items-start gap-2">
                  <input type="checkbox" name="nafCodeId" value={o.codeId} defaultChecked={data?.codeIds.includes(o.codeId)} className="mt-1" />
                  <span>
                    <span className="font-mono font-bold">{o.code}</span> {o.label} <span className="text-xs text-muted">({o.nomenclatureLabel})</span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </Card>
      </ActionForm>
    </>
  );
}
