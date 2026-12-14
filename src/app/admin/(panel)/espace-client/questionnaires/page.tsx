import Link from 'next/link';
import { count, desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { claims, questionnaireQuestions, questionnaires, questionnaireVersions } from '@/lib/db/schema';
import { requireEc } from '@/lib/espace-client/server';
import { saveQuestionnaire } from '@/lib/espace-client/actions/admin-questionnaires';
import { ActionForm } from '@/components/admin/ActionForm';
import { Badge, Card, PageHeader, Table, td } from '@/components/admin/ui';
import { dateFr } from '@/components/admin/espace-client/parts';

export const metadata = { title: 'Questionnaires — Espace client' };

export default async function QuestionnairesPage() {
  await requireEc('ec:questionnaires');
  const [rows, qCounts, cCounts, versions] = await Promise.all([
    db.select().from(questionnaires).orderBy(desc(questionnaires.updatedAt)),
    db.select({ id: questionnaireQuestions.questionnaireId, n: count() }).from(questionnaireQuestions).groupBy(questionnaireQuestions.questionnaireId),
    db.select({ id: claims.questionnaireId, n: count() }).from(claims).groupBy(claims.questionnaireId),
    db.select({ id: questionnaireVersions.id, version: questionnaireVersions.version }).from(questionnaireVersions),
  ]);
  const nQ = Object.fromEntries(qCounts.map((r) => [r.id, r.n]));
  const nC = Object.fromEntries(cCounts.map((r) => [r.id ?? '', r.n]));
  const vNum = Object.fromEntries(versions.map((v) => [v.id, v.version]));
  return (
    <>
      <PageHeader
        title="Questionnaires de déclaration"
        description="Aucun questionnaire n’est fourni par défaut : les questions, choix, règles et associations sont entièrement définis ici. Chaque déclaration conserve la version utilisée."
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Table head={['Questionnaire', 'Questions', 'Version publiée', 'État', 'Déclarations', 'Modifié']}>
            {rows.map((q) => (
              <tr key={q.id}>
                <td className={td}>
                  <Link className="link font-bold" href={`/admin/espace-client/questionnaires/${q.id}`}>{q.name}</Link>
                  {q.description && <span className="block text-xs text-muted">{q.description}</span>}
                </td>
                <td className={td}>{nQ[q.id] ?? 0}</td>
                <td className={td}>{q.currentVersionId ? `v${vNum[q.currentVersionId] ?? '?'}` : '—'}</td>
                <td className={td}>{q.active ? <Badge tone="bg-emerald-100 text-emerald-800">Actif</Badge> : <Badge>Inactif</Badge>}</td>
                <td className={td}>{nC[q.id] ?? 0}</td>
                <td className={td}>{dateFr(q.updatedAt)}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td className={td} colSpan={6}>Aucun questionnaire. Les clients ne peuvent pas déclarer de sinistre tant qu’aucun questionnaire n’est publié et activé.</td>
              </tr>
            )}
          </Table>
        </div>
        <Card title="Nouveau questionnaire">
          <ActionForm action={saveQuestionnaire} submitLabel="Créer" redirectTo="/admin/espace-client/questionnaires">
            <div className="space-y-3">
              <label className="block">
                <span className="field-label">Nom</span>
                <input name="name" required className="field-input" />
              </label>
              <label className="block">
                <span className="field-label">Description (interne)</span>
                <textarea name="description" rows={2} className="field-input" />
              </label>
            </div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
