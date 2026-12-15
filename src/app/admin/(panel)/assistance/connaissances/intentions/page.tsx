import { asc, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatIntents, chatScenarios, type ChatIntent } from '@/lib/db/schema';
import { requireChat } from '@/lib/assistance/server';
import { saveIntentAction } from '@/lib/assistance/actions';
import { Badge, Card, Empty, PageHeader } from '@/components/admin/ui';
import { ActionForm } from '@/components/admin/ActionForm';

export const metadata = { title: 'Intentions – Assistance' };

const field = 'field-input min-h-0 py-2 text-sm';

function IntentFields({ i, scenarios }: { i?: ChatIntent; scenarios: { id: string; title: string }[] }) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <label className="grid gap-1 text-sm font-semibold">
        Clé technique
        <input name="key" required maxLength={60} defaultValue={i?.key} className={field} placeholder="ex. declarer_sinistre" />
      </label>
      <label className="grid gap-1 text-sm font-semibold">
        Libellé (proposé au client lors d’une clarification)
        <input name="label" required maxLength={120} defaultValue={i?.label} className={field} />
      </label>
      <label className="grid gap-1 text-sm font-semibold">
        Catégorie (utilisée pour l’affectation)
        <input name="category" maxLength={80} defaultValue={i?.category} className={field} />
      </label>
      <label className="grid gap-1 text-sm font-semibold">
        Sous-catégorie
        <input name="subcategory" maxLength={80} defaultValue={i?.subcategory} className={field} />
      </label>
      <label className="grid gap-1 text-sm font-semibold md:col-span-2">
        Description
        <textarea name="description" rows={2} maxLength={1000} defaultValue={i?.description} className="field-input text-sm" />
      </label>
      <label className="grid gap-1 text-sm font-semibold">
        Scénario déclenché
        <select name="scenarioId" defaultValue={i?.scenarioId ?? ''} className={field}>
          <option value="">Aucun (réponse de la connaissance)</option>
          {scenarios.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
      </label>
      <div className="grid content-end gap-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="alwaysHuman" defaultChecked={i?.alwaysHuman} />
          Toujours transférer à un conseiller après la réponse
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="active" defaultChecked={i?.active ?? true} />
          Active
        </label>
      </div>
    </div>
  );
}

export default async function IntentsPage() {
  await requireChat('chat:knowledge');
  const [intents, scenarios] = await Promise.all([
    db
      .select({ i: chatIntents, knowledge: sql<number>`(select count(*)::int from chat_knowledge k where k.intent_id = ${chatIntents.id})` })
      .from(chatIntents)
      .orderBy(asc(chatIntents.category), asc(chatIntents.label)),
    db.select({ id: chatScenarios.id, title: chatScenarios.title }).from(chatScenarios).orderBy(asc(chatScenarios.title)),
  ]);
  return (
    <>
      <PageHeader title="Intentions" description="Ce que l’utilisateur cherche à faire. Chaque intention regroupe une ou plusieurs connaissances, peut déclencher un scénario ou imposer un conseiller." />
      <Card className="mb-6" title="Nouvelle intention">
        <ActionForm action={saveIntentAction.bind(null, null)} submitLabel="Créer" resetOnSuccess>
          <IntentFields scenarios={scenarios} />
        </ActionForm>
      </Card>
      {intents.length === 0 ? (
        <Empty>Aucune intention.</Empty>
      ) : (
        <ul className="grid gap-2">
          {intents.map(({ i, knowledge }) => (
            <li key={i.id}>
              <details className="rounded-2xl border border-line bg-white p-4">
                <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                  <span className="font-semibold text-navy">{i.label}</span>
                  <code className="text-xs text-muted">{i.key}</code>
                  {i.category && <Badge>{i.category}</Badge>}
                  {i.alwaysHuman && <Badge tone="bg-amber-100 text-amber-800">Conseiller</Badge>}
                  {i.scenarioId && <Badge tone="bg-sky text-navy">Scénario</Badge>}
                  {!i.active && <Badge tone="bg-slate-200 text-slate-600">Inactive</Badge>}
                  <span className="text-xs text-muted">
                    {knowledge} connaissance(s) · reconnue {i.matchCount} fois
                  </span>
                </summary>
                <div className="mt-3">
                  <ActionForm action={saveIntentAction.bind(null, i.id)}>
                    <IntentFields i={i} scenarios={scenarios} />
                  </ActionForm>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
