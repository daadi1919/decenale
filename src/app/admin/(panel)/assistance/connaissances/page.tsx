import Link from 'next/link';
import { and, asc, desc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatIntents, chatKnowledge, users } from '@/lib/db/schema';
import { requireChat } from '@/lib/assistance/server';
import { KNOWLEDGE_STATUSES, KNOWLEDGE_KINDS, knowledgeStatusInfo, isSensitiveKind } from '@/lib/assistance/config';
import { importStarterAction } from '@/lib/assistance/actions';
import { Badge, Empty, PageHeader, Table, td } from '@/components/admin/ui';
import { RunButton } from '@/components/admin/veille/parts';

export const metadata = { title: 'Base de connaissances – Assistance' };

export default async function KnowledgeList({ searchParams }: PageProps<'/admin/assistance/connaissances'>) {
  await requireChat('chat:knowledge');
  const sp = await searchParams;
  const statut = typeof sp.statut === 'string' && KNOWLEDGE_STATUSES.some((s) => s.value === sp.statut) ? sp.statut : '';
  const q = typeof sp.q === 'string' ? sp.q.trim().slice(0, 80) : '';
  const today = new Date().toISOString().slice(0, 10);
  const where: (SQL | undefined)[] = [];
  if (statut === 'to_review') where.push(or(eq(chatKnowledge.status, 'to_review'), sql`${chatKnowledge.reviewAt} <= ${today}`));
  else if (statut) where.push(eq(chatKnowledge.status, statut as never));
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    where.push(or(ilike(chatKnowledge.title, like), ilike(chatKnowledge.answer, like), ilike(chatKnowledge.category, like), sql`${chatKnowledge.questions}::text ilike ${like}`));
  }
  const rows = await db
    .select({ k: chatKnowledge, intent: chatIntents.label, author: users.name })
    .from(chatKnowledge)
    .leftJoin(chatIntents, eq(chatIntents.id, chatKnowledge.intentId))
    .leftJoin(users, eq(users.id, chatKnowledge.authorId))
    .where(and(...where))
    .orderBy(asc(chatKnowledge.category), desc(chatKnowledge.updatedAt))
    .limit(300);
  const counts = await db.select({ status: chatKnowledge.status, n: sql<number>`count(*)::int` }).from(chatKnowledge).groupBy(chatKnowledge.status);
  const total = counts.reduce((a, c) => a + c.n, 0);
  return (
    <>
      <PageHeader
        title="Base de connaissances"
        description="Seules les connaissances publiées, valides à la date du jour et adaptées au canal sont utilisées par l’assistant. Toute modification d’une connaissance publiée la renvoie en validation."
        actions={
          <>
            <Link href="/admin/assistance/connaissances/nouvelle" className="btn btn-sm">
              Nouvelle connaissance
            </Link>
            {total === 0 && <RunButton action={importStarterAction}>Importer le pack de démarrage</RunButton>}
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href="/admin/assistance/connaissances" className={`rounded-full border px-3 py-1 text-sm ${!statut ? 'border-navy bg-navy text-white' : 'border-line bg-white'}`}>
          Toutes ({total})
        </Link>
        {KNOWLEDGE_STATUSES.map((s) => (
          <Link key={s.value} href={`/admin/assistance/connaissances?statut=${s.value}`} className={`rounded-full border px-3 py-1 text-sm ${statut === s.value ? 'border-navy bg-navy text-white' : 'border-line bg-white'}`}>
            {s.label} ({counts.find((c) => c.status === s.value)?.n ?? 0})
          </Link>
        ))}
        <form method="get" className="ml-auto">
          {statut && <input type="hidden" name="statut" value={statut} />}
          <input name="q" defaultValue={q} placeholder="Rechercher…" className="field-input min-h-0 py-1.5 text-sm" aria-label="Rechercher une connaissance" />
        </form>
      </div>
      {total === 0 && (
        <p className="mb-4 rounded-xl border border-line bg-white p-4 text-sm text-muted">
          La base est vide. Le pack de démarrage propose dix sujets courants (déclaration de sinistre, attestation, contrats, devis…) : ils arrivent « en attente de validation » et ne sont utilisés qu’après votre relecture et publication.
        </p>
      )}
      {rows.length === 0 ? (
        <Empty>Aucune connaissance.</Empty>
      ) : (
        <Table head={['Titre', 'Intention', 'Type', 'Statut', 'Utilisation', 'Mise à jour']}>
          {rows.map(({ k, intent, author }) => {
            const expired = k.validUntil && k.validUntil < today;
            const review = k.reviewAt && k.reviewAt <= today;
            return (
              <tr key={k.id}>
                <td className={td}>
                  <Link href={`/admin/assistance/connaissances/${k.id}`} className="font-semibold text-navy hover:underline">
                    {k.title}
                  </Link>
                  <span className="block text-xs text-muted">
                    {k.category || 'Sans catégorie'} · {k.questions.length + k.variants.length} formulation(s) · {k.audience === 'all' ? 'Tous publics' : k.audience === 'client' ? 'Clients connectés' : 'Visiteurs'}
                  </span>
                </td>
                <td className={td}>{intent ?? '—'}</td>
                <td className={td}>
                  {KNOWLEDGE_KINDS.find((x) => x.value === k.kind)?.label ?? (k.kind || 'Type à choisir')}
                  {isSensitiveKind(k.kind) && <span className="block text-xs text-amber-700">Sensible</span>}
                </td>
                <td className={td}>
                  <Badge tone={knowledgeStatusInfo(k.status).tone}>{knowledgeStatusInfo(k.status).label}</Badge>
                  {expired && <span className="block text-xs text-err">Validité expirée</span>}
                  {review && !expired && <span className="block text-xs text-amber-700">Révision due</span>}
                </td>
                <td className={td}>
                  {k.usageCount} · 👍 {k.helpfulCount} · 👎 {k.unhelpfulCount}
                </td>
                <td className={td}>
                  {k.updatedAt.toLocaleDateString('fr-FR')}
                  <span className="block text-xs text-muted">{author ?? ''}</span>
                </td>
              </tr>
            );
          })}
        </Table>
      )}
    </>
  );
}
