import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireEc } from '@/lib/espace-client/server';
import { loadDraftDefinition } from '@/lib/espace-client/questionnaire/draft';
import { PageHeader } from '@/components/admin/ui';
import { QuestionnairePreview } from '@/components/admin/espace-client/QuestionnairePreview';

export default async function QuestionnairePreviewPage({ params }: PageProps<'/admin/espace-client/questionnaires/[id]/apercu'>) {
  await requireEc('ec:questionnaires');
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const draft = await loadDraftDefinition(id);
  if (!draft) notFound();
  return (
    <>
      <PageHeader
        title={`Aperçu : ${draft.name}`}
        back={{ href: `/admin/espace-client/questionnaires/${id}`, label: 'Retour à l’éditeur' }}
        description="Simulation du brouillon dans le navigateur : rien n’est enregistré. Les conditions portant sur le contrat, le produit ou le partenaire sont évaluées sans contrat réel."
      />
      <QuestionnairePreview def={draft.def} />
    </>
  );
}
