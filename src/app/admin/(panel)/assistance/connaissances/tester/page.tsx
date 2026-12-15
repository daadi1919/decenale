import { requireChat, getChatSettings } from '@/lib/assistance/server';
import { getKnowledgeIndex } from '@/lib/assistance/knowledge';
import { containsPhrase, decide, match, smallTalk, splitIntents } from '@/lib/assistance/nlu';
import { Card, PageHeader, Table, td } from '@/components/admin/ui';

export const metadata = { title: 'Tester l’assistant – Assistance' };

export default async function TesterPage({ searchParams }: PageProps<'/admin/assistance/connaissances/tester'>) {
  await requireChat('chat:knowledge');
  const sp = await searchParams;
  const q = typeof sp.q === 'string' ? sp.q.slice(0, 500) : '';
  const channel = sp.canal === 'client' ? 'client' : 'public';
  const settings = await getChatSettings();
  const idx = q ? await getKnowledgeIndex(channel, { boost: settings.learning.autoBoost, maxBoost: settings.learning.maxBoost }) : null;
  const r = idx ? match(q, idx.index, 8) : null;
  const decision = r ? decide(r.candidates, settings.thresholds) : null;
  const rules = q
    ? [
        containsPhrase(q, settings.handoff.complaintPhrases) && 'Réclamation détectée → transfert prioritaire',
        containsPhrase(q, settings.handoff.requestPhrases) && 'Demande de conseiller → transfert',
        containsPhrase(q, settings.handoff.urgentPhrases) && 'Urgence → priorité urgente',
        containsPhrase(q, settings.handoff.unhelpfulPhrases) && 'Insatisfaction → proposition de conseiller',
        smallTalk(q) && `Formule de politesse (${smallTalk(q)})`,
      ].filter(Boolean)
    : [];
  const segments = q ? splitIntents(q) : [];
  return (
    <>
      <PageHeader title="Tester l’assistant" description="Vérifiez ce que l’assistant comprend d’une phrase, avec les connaissances publiées actuellement. Les scores sont internes et ne sont jamais montrés aux clients." />
      <Card className="mb-6">
        <form method="get" className="flex flex-wrap gap-2">
          <input name="q" defaultValue={q} required maxLength={500} placeholder="Ex. : j’ai un dégât des eaux sur un chantier" className="field-input min-h-0 flex-1 py-2 text-sm" aria-label="Phrase à tester" />
          <select name="canal" defaultValue={channel} className="field-input min-h-0 w-auto py-2 text-sm" aria-label="Canal">
            <option value="public">Site public</option>
            <option value="client">Espace client</option>
          </select>
          <button className="btn btn-sm" type="submit">
            Analyser
          </button>
        </form>
      </Card>
      {r && decision && (
        <div className="grid gap-4">
          <Card title="Analyse">
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted">Texte normalisé (après synonymes)</dt>
                <dd className="font-mono">{r.analyzed.norm || '—'}</dd>
              </div>
              <div>
                <dt className="text-muted">Corrections orthographiques</dt>
                <dd>{r.analyzed.corrections.length ? r.analyzed.corrections.map((c) => `${c.from} → ${c.to}`).join(', ') : 'Aucune'}</dd>
              </div>
              <div>
                <dt className="text-muted">Règles déclenchées</dt>
                <dd>{rules.length ? rules.join(' · ') : 'Aucune'}</dd>
              </div>
              <div>
                <dt className="text-muted">Questions distinctes repérées</dt>
                <dd>{segments.length > 1 ? segments.join(' / ') : 'Une seule'}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-muted">Décision (seuils : réponse ≥ {settings.thresholds.direct}, clarification ≥ {settings.thresholds.clarify}, écart minimal {settings.thresholds.margin})</dt>
                <dd className="font-semibold">
                  {decision.kind === 'answer' ? `Réponse directe : « ${decision.candidate.doc.label} »` : decision.kind === 'clarify' ? `Demande de précision entre : ${decision.candidates.map((c) => `« ${c.doc.label} »`).join(', ')}` : 'Non compris : reformulation demandée, puis conseiller proposé'}
                </dd>
              </div>
            </dl>
          </Card>
          <Table head={['Connaissance', 'Intention', 'Score', 'Formulation la plus proche']}>
            {r.candidates.map((c) => (
              <tr key={c.doc.id}>
                <td className={td}>{idx!.meta.get(c.doc.id)?.title ?? c.doc.label}</td>
                <td className={td}>{c.doc.intentKey ?? '—'}</td>
                <td className={`${td} font-semibold`}>{c.score}</td>
                <td className={`${td} font-mono text-xs`}>{c.phrase ?? '—'}</td>
              </tr>
            ))}
          </Table>
        </div>
      )}
    </>
  );
}
