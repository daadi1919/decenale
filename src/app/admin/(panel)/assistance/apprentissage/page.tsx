import Link from 'next/link';
import { and, asc, desc, eq, gt, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatIntents, chatKnowledge, chatProposals, chatUnresolved, users } from '@/lib/db/schema';
import { getChatSettings, hasChat, requireChat } from '@/lib/assistance/server';
import { KNOWLEDGE_KINDS } from '@/lib/assistance/config';
import { reviewProposalAction, unresolvedAction } from '@/lib/assistance/actions';
import { Badge, Card, Empty, PageHeader, Table, td } from '@/components/admin/ui';
import { ActionForm } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';

export const metadata = { title: 'Apprentissage – Assistance' };

const KIND_LABELS: Record<string, string> = {
  variant: 'Nouvelle formulation',
  synonym: 'Synonyme',
  knowledge: 'Nouvelle connaissance',
  answer_change: 'Modification de réponse',
};
const UNRESOLVED_LABELS: Record<string, string> = {
  not_understood: 'Non comprise',
  ambiguous: 'Ambiguë',
  no_answer: 'Sans réponse',
  unhelpful: 'Réponse jugée inutile',
};
const field = 'field-input min-h-0 py-1.5 text-sm';

export default async function LearningPage() {
  const user = await requireChat('chat:knowledge');
  const [settings, canValidate, proposals, unresolved, flagged, intents] = await Promise.all([
    getChatSettings(),
    hasChat(user, 'chat:validate'),
    db
      .select({ p: chatProposals, knowledge: chatKnowledge.title, by: users.name })
      .from(chatProposals)
      .leftJoin(chatKnowledge, eq(chatKnowledge.id, chatProposals.knowledgeId))
      .leftJoin(users, eq(users.id, chatProposals.proposedById))
      .where(eq(chatProposals.status, 'pending'))
      .orderBy(desc(chatProposals.support), desc(chatProposals.createdAt))
      .limit(100),
    db.select().from(chatUnresolved).where(eq(chatUnresolved.status, 'open')).orderBy(desc(chatUnresolved.occurrences), desc(chatUnresolved.lastSeenAt)).limit(100),
    db
      .select({ id: chatKnowledge.id, title: chatKnowledge.title, helpful: chatKnowledge.helpfulCount, unhelpful: chatKnowledge.unhelpfulCount, usage: chatKnowledge.usageCount })
      .from(chatKnowledge)
      .where(and(eq(chatKnowledge.status, 'published'), gt(chatKnowledge.unhelpfulCount, chatKnowledge.helpfulCount), sql`${chatKnowledge.unhelpfulCount} >= 2`))
      .orderBy(desc(chatKnowledge.unhelpfulCount))
      .limit(30),
    db.select({ id: chatIntents.id, label: chatIntents.label }).from(chatIntents).where(eq(chatIntents.active, true)).orderBy(asc(chatIntents.label)),
  ]);
  return (
    <>
      <PageHeader
        title="Apprentissage"
        description="L’assistant n’apprend jamais seul qu’une garantie s’applique, qu’un sinistre est couvert ou qu’un tarif est correct : toute nouvelle réponse passe par une validation humaine."
      />
      <Card className="mb-6" title="Ce qui est automatique (niveau 1)">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>
            Classement des réponses : {settings.learning.autoBoost ? `actif, ajustement borné à ±${settings.learning.maxBoost} points après ${settings.learning.minFeedback} avis issus de conversations distinctes.` : 'désactivé.'}
          </li>
          <li>
            Ajout de formulations confirmées : {settings.learning.autoVariants ? `actif après ${settings.learning.variantSupport} conversations distinctes, jamais pour une information sensible.` : 'désactivé : chaque formulation est proposée ci-dessous.'}
          </li>
          <li>Questions non résolues : regroupées et anonymisées ci-dessous.</li>
        </ul>
        <p className="mt-2 text-xs text-muted">Ces réglages se modifient dans Paramètres › Apprentissage.</p>
      </Card>

      <h2 className="mb-3 text-lg font-extrabold">Propositions à valider ({proposals.length})</h2>
      {proposals.length === 0 ? (
        <Empty>Aucune proposition en attente.</Empty>
      ) : (
        <ul className="mb-8 grid gap-3">
          {proposals.map(({ p, knowledge, by }) => {
            const pl = p.payload as Record<string, string | undefined>;
            return (
              <li key={p.id} className="rounded-2xl border border-line bg-white p-4 text-sm">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Badge>{KIND_LABELS[p.kind] ?? p.kind}</Badge>
                  <span className="text-xs text-muted">
                    {p.createdAt.toLocaleDateString('fr-FR')} · {by ? `proposée par ${by}` : 'proposée automatiquement'} · {p.support} conversation(s)
                  </span>
                  {knowledge && p.knowledgeId && (
                    <Link href={`/admin/assistance/connaissances/${p.knowledgeId}`} className="link text-xs">
                      {knowledge}
                    </Link>
                  )}
                </div>
                {p.kind === 'variant' && <p>« {pl.text} »</p>}
                {p.kind === 'synonym' && (
                  <p>
                    « {pl.equivalent} » ⇒ « {pl.term} »
                  </p>
                )}
                {p.kind === 'answer_change' && <p className="whitespace-pre-line text-muted">{pl.note}</p>}
                {canValidate ? (
                  <div className="mt-3 grid gap-2">
                    {p.kind === 'knowledge' ? (
                      <ActionForm action={reviewProposalAction.bind(null, p.id, 'approve')} submitLabel="Valider et publier" className="grid gap-2 md:grid-cols-2">
                        <label className="grid gap-1 text-xs font-semibold">
                          Titre
                          <input name="title" defaultValue={(pl.question ?? '').slice(0, 120)} className={field} />
                        </label>
                        <label className="grid gap-1 text-xs font-semibold">
                          Type d’information
                          <select name="kind" defaultValue="" required className={field}>
                            <option value="" disabled>
                              — Choisir la sensibilité —
                            </option>
                            {KNOWLEDGE_KINDS.map((k) => (
                              <option key={k.value} value={k.value}>
                                {k.label}
                                {k.sensitive ? ' (sensible)' : ''}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="grid gap-1 text-xs font-semibold md:col-span-2">
                          Question (anonymisée)
                          <input name="question" defaultValue={pl.question} className={field} />
                        </label>
                        <label className="grid gap-1 text-xs font-semibold md:col-span-2">
                          Réponse (relisez-la : elle doit valoir pour tous les clients)
                          <textarea name="answer" rows={4} defaultValue={pl.answer} className="field-input text-sm" />
                        </label>
                        <label className="grid gap-1 text-xs font-semibold">
                          Intention
                          <select name="intentId" defaultValue="" className={field}>
                            <option value="">Aucune</option>
                            {intents.map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="grid gap-1 text-xs font-semibold">
                          Note
                          <input name="note" className={field} />
                        </label>
                      </ActionForm>
                    ) : (
                      <ActionForm action={reviewProposalAction.bind(null, p.id, 'approve')} submitLabel="Valider" inlineSubmit submitClassName="btn btn-sm">
                        {p.kind === 'variant' && <input name="question" defaultValue={pl.text} className={field} aria-label="Formulation" />}
                      </ActionForm>
                    )}
                    <ActionForm action={reviewProposalAction.bind(null, p.id, 'reject')} submitLabel="Rejeter" inlineSubmit submitClassName="btn-secondary btn-sm">
                      <input name="note" placeholder="Motif du rejet (facultatif)" className={field} />
                    </ActionForm>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-muted">Validation réservée aux collaborateurs habilités.</p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <h2 className="mb-3 text-lg font-extrabold">Questions non résolues ({unresolved.length})</h2>
      {unresolved.length === 0 ? (
        <Empty>Aucune question non résolue.</Empty>
      ) : (
        <div className="mb-8">
          <Table head={['Question (anonymisée)', 'Type', 'Occurrences', 'Meilleure piste', 'Actions']}>
            {unresolved.map((u) => (
              <tr key={u.id}>
                <td className={td}>{u.sample}</td>
                <td className={td}>{UNRESOLVED_LABELS[u.kind] ?? u.kind}</td>
                <td className={td}>
                  {u.occurrences}
                  <span className="block text-xs text-muted">dernière : {u.lastSeenAt.toLocaleDateString('fr-FR')}</span>
                </td>
                <td className={td}>{u.bestIntentKey ? `${u.bestIntentKey} (${u.bestScore})` : '—'}</td>
                <td className={td}>
                  <div className="flex flex-wrap gap-2">
                    <RunButton action={unresolvedAction.bind(null, u.id, 'draft')} className="text-xs font-semibold text-brand-dark underline">
                      Créer un brouillon
                    </RunButton>
                    <RunButton action={unresolvedAction.bind(null, u.id, 'ignore')} className="text-xs text-muted underline">
                      Ignorer
                    </RunButton>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        </div>
      )}

      <h2 className="mb-3 text-lg font-extrabold">Réponses publiées jugées peu utiles</h2>
      {flagged.length === 0 ? (
        <Empty>Aucune réponse signalée.</Empty>
      ) : (
        <Table head={['Connaissance', 'Utilisations', 'Avis']}>
          {flagged.map((k) => (
            <tr key={k.id}>
              <td className={td}>
                <Link href={`/admin/assistance/connaissances/${k.id}`} className="font-semibold text-navy hover:underline">
                  {k.title}
                </Link>
              </td>
              <td className={td}>{k.usage}</td>
              <td className={td}>
                👍 {k.helpful} · 👎 {k.unhelpful}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
