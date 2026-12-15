import { notFound } from 'next/navigation';
import { asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { chatScenarioVersions, chatScenarios, partners, users } from '@/lib/db/schema';
import { requireChat } from '@/lib/assistance/server';
import { AUDIENCES } from '@/lib/assistance/config';
import { publishScenarioAction, saveScenarioAction } from '@/lib/assistance/actions';
import { Card, PageHeader } from '@/components/admin/ui';
import { ActionForm } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { StepEditor } from '@/components/admin/assistance/StepEditor';

export const metadata = { title: 'Scénario – Assistance' };
const field = 'field-input min-h-0 py-2 text-sm';

export default async function ScenarioPage({ params }: PageProps<'/admin/assistance/scenarios/[id]'>) {
  await requireChat('chat:scenarios');
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [s] = await db.select().from(chatScenarios).where(eq(chatScenarios.id, id));
  if (!s) notFound();
  const [versions, partnerRows] = await Promise.all([
    db.select({ v: chatScenarioVersions, by: users.name }).from(chatScenarioVersions).leftJoin(users, eq(users.id, chatScenarioVersions.publishedById)).where(eq(chatScenarioVersions.scenarioId, id)).orderBy(desc(chatScenarioVersions.version)),
    db.select({ id: partners.id, name: partners.name }).from(partners).orderBy(asc(partners.name)),
  ]);
  const current = versions.find((x) => x.v.id === s.publishedVersionId);
  return (
    <>
      <PageHeader
        title={s.title}
        back={{ href: '/admin/assistance/scenarios', label: 'Scénarios' }}
        description={current ? `Version en service : v${current.v.version} (${current.v.createdAt.toLocaleDateString('fr-FR')}). Le brouillon ci-dessous n’est utilisé qu’après publication.` : 'Jamais publié : le scénario n’est pas encore utilisé.'}
        actions={
          <RunButton action={publishScenarioAction.bind(null, s.id)} className="btn btn-sm">
            Publier le brouillon enregistré
          </RunButton>
        }
      />
      <ActionForm action={saveScenarioAction.bind(null, s.id)} submitLabel="Enregistrer le brouillon" className="grid gap-5">
        <Card title="Paramètres">
          <div className="grid gap-3 md:grid-cols-2">
            <label className="grid gap-1 text-sm font-semibold">
              Clé technique
              <input name="key" required maxLength={60} defaultValue={s.key} className={field} />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              Titre
              <input name="title" required maxLength={120} defaultValue={s.title} className={field} />
            </label>
            <label className="grid gap-1 text-sm font-semibold md:col-span-2">
              Description
              <textarea name="description" rows={2} maxLength={1000} defaultValue={s.description} className="field-input text-sm" />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              Public
              <select name="audience" defaultValue={s.audience} className={field}>
                {AUDIENCES.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
              <span className="text-xs font-normal text-muted">Un scénario qui utilise des contrats, des dossiers ou des fichiers exige un client connecté.</span>
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              Fournisseur concerné
              <select name="partnerId" defaultValue={s.partnerId ?? ''} className={field}>
                <option value="">Tous</option>
                {partnerRows.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              Type de contrat concerné
              <input name="contractType" maxLength={80} defaultValue={s.contractType} className={field} />
            </label>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" name="active" defaultChecked={s.active} />
              Actif
            </label>
          </div>
        </Card>
        <Card title="Étapes (brouillon)">
          <StepEditor initial={s.draft} />
        </Card>
      </ActionForm>
      <Card className="mt-6" title="Versions publiées">
        {versions.length === 0 ? (
          <p className="text-sm text-muted">Aucune version publiée.</p>
        ) : (
          <ul className="grid gap-1 text-sm">
            {versions.map(({ v, by }) => (
              <li key={v.id}>
                v{v.version} · {v.createdAt.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · {by ?? '—'}
                {v.id === s.publishedVersionId ? ' · en service' : ''}
                {' · '}
                {((v.definition as { steps?: unknown[] }).steps ?? []).length} étape(s)
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted">Une conversation commencée sur une version la termine sur cette même version, même si une nouvelle version est publiée entre-temps.</p>
      </Card>
    </>
  );
}
