import { notFound } from 'next/navigation';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { chatKnowledge, chatKnowledgeRevisions, users } from '@/lib/db/schema';
import { hasChat, requireChat } from '@/lib/assistance/server';
import { getChatSettings } from '@/lib/assistance/server';
import { isSensitiveKind, knowledgeStatusInfo, type KnowledgeStatus } from '@/lib/assistance/config';
import { setKnowledgeStatusAction } from '@/lib/assistance/actions';
import { Badge, Card, PageHeader } from '@/components/admin/ui';
import { RunButton } from '@/components/admin/veille/parts';
import { KnowledgeForm } from '@/components/admin/assistance/KnowledgeForm';

export const metadata = { title: 'Connaissance – Assistance' };

const TRANSITIONS: Record<string, { to: KnowledgeStatus; label: string; validate?: boolean; primary?: boolean }[]> = {
  draft: [{ to: 'pending', label: 'Soumettre à validation', primary: true }, { to: 'archived', label: 'Archiver' }],
  pending: [{ to: 'published', label: 'Valider et publier', validate: true, primary: true }, { to: 'draft', label: 'Renvoyer en brouillon' }],
  published: [{ to: 'to_review', label: 'Marquer à réviser' }, { to: 'disabled', label: 'Désactiver' }, { to: 'archived', label: 'Archiver' }],
  to_review: [{ to: 'published', label: 'Confirmer et republier', validate: true, primary: true }, { to: 'draft', label: 'Repasser en brouillon' }, { to: 'disabled', label: 'Désactiver' }],
  disabled: [{ to: 'pending', label: 'Resoumettre à validation' }, { to: 'archived', label: 'Archiver' }],
  archived: [{ to: 'draft', label: 'Restaurer en brouillon' }],
};

export default async function KnowledgePage({ params }: PageProps<'/admin/assistance/connaissances/[id]'>) {
  const user = await requireChat('chat:knowledge');
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [k] = await db.select().from(chatKnowledge).where(eq(chatKnowledge.id, id));
  if (!k) notFound();
  const [revisions, canValidate, settings, [author], [validator]] = await Promise.all([
    db.select({ r: chatKnowledgeRevisions, user: users.name }).from(chatKnowledgeRevisions).leftJoin(users, eq(users.id, chatKnowledgeRevisions.userId)).where(eq(chatKnowledgeRevisions.knowledgeId, id)).orderBy(desc(chatKnowledgeRevisions.createdAt)).limit(50),
    hasChat(user, 'chat:validate'),
    getChatSettings(),
    k.authorId ? db.select({ name: users.name }).from(users).where(eq(users.id, k.authorId)) : Promise.resolve([]),
    k.validatorId ? db.select({ name: users.name }).from(users).where(eq(users.id, k.validatorId)) : Promise.resolve([]),
  ]);
  const fourEyesBlocked = settings.learning.fourEyes && isSensitiveKind(k.kind) && k.authorId === user.id;
  const st = knowledgeStatusInfo(k.status);
  return (
    <>
      <PageHeader title={k.title} back={{ href: '/admin/assistance/connaissances', label: 'Base de connaissances' }} description={<>Version {k.version} · créée par {author?.name ?? '—'}{validator ? ` · validée par ${validator.name} le ${k.validatedAt?.toLocaleDateString('fr-FR')}` : ''}</>} />
      <Card className="mb-5" title={<span className="flex items-center gap-2">Statut <Badge tone={st.tone}>{st.label}</Badge></span>}>
        <div className="flex flex-wrap gap-2">
          {(TRANSITIONS[k.status] ?? []).map((t) =>
            t.validate && (!canValidate || fourEyesBlocked) ? (
              <span key={t.to} className="text-sm text-muted">
                {!canValidate ? 'Validation réservée aux collaborateurs habilités.' : 'Information sensible : la validation doit être faite par une autre personne que l’auteur.'}
              </span>
            ) : (
              <RunButton key={t.to} action={setKnowledgeStatusAction.bind(null, k.id, t.to)} className={t.primary ? 'btn btn-sm' : 'btn-secondary btn-sm'}>
                {t.label}
              </RunButton>
            ),
          )}
        </div>
        <p className="mt-3 text-sm text-muted">
          Utilisée {k.usageCount} fois · jugée utile {k.helpfulCount} fois, inutile {k.unhelpfulCount} fois · ajustement appris : {k.boost > 0 ? `+${k.boost}` : k.boost} (borné à ±{settings.learning.maxBoost}).
        </p>
      </Card>
      <KnowledgeForm k={k} />
      <Card className="mt-6" title="Historique des versions">
        {revisions.length === 0 ? (
          <p className="text-sm text-muted">Aucun historique.</p>
        ) : (
          <ul className="grid gap-2 text-sm">
            {revisions.map(({ r, user: u }) => {
              const snap = r.snapshot as { answer?: string; status?: string; title?: string };
              return (
                <li key={r.id} className="rounded-xl border border-line p-3">
                  <p className="font-semibold">
                    {r.createdAt.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · {r.action} · v{r.version} · {u ?? 'automatique'}
                  </p>
                  {r.note && <p className="text-xs text-muted">{r.note}</p>}
                  <details className="mt-1">
                    <summary className="cursor-pointer text-xs text-navy">Contenu avant l’opération ({knowledgeStatusInfo(snap.status ?? '').label})</summary>
                    <p className="mt-1 text-xs font-semibold">{snap.title}</p>
                    <p className="text-xs whitespace-pre-line text-muted">{snap.answer}</p>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
