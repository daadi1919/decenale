import Link from 'next/link';
import { requireClient } from '@/lib/espace-client/client-auth';
import { clientContracts, contractLabel, questionnairesFor } from '@/lib/espace-client/claims';
import { startClaimAction } from '@/lib/espace-client/actions/client';
import { EcForm } from '@/components/espace-client/forms';
import { EcCard, EcTitle, EmptyState } from '@/components/espace-client/ui';

export const metadata = { title: 'Déclarer un sinistre' };

export default async function NouveauSinistrePage({ searchParams }: PageProps<'/espace-client/sinistres/nouveau'>) {
  const me = await requireClient();
  const sp = await searchParams;
  const contracts = await clientContracts(me.id);
  const chosenId = typeof sp.contrat === 'string' ? sp.contrat : contracts.length === 1 ? contracts[0]!.contract.id : '';
  const chosen = contracts.find((c) => c.contract.id === chosenId)?.contract ?? null;
  const step2 = Boolean(chosen) || contracts.length === 0 || sp.contrat === 'aucun';
  const questionnaires = step2 ? await questionnairesFor(chosen) : [];

  return (
    <>
      <EcTitle title="Déclarer un sinistre" back={{ href: '/espace-client/sinistres', label: 'Mes sinistres' }} intro="Répondez aux questions une à une. Vos réponses sont enregistrées au fur et à mesure : vous pourrez reprendre plus tard." />
      {!step2 ? (
        <EcCard title="1. Choisissez le contrat concerné">
          <form method="get" className="grid gap-2">
            {contracts.map(({ contract: c, productName, companyName }) => (
              <label key={c.id} className="flex items-start gap-3 rounded-xl border border-line px-4 py-3 hover:bg-mist">
                <input type="radio" name="contrat" value={c.id} required className="mt-1" />
                <span>
                  <span className="font-semibold">{contractLabel(c, productName)}</span>
                  <span className="block text-sm text-muted">{companyName}</span>
                </span>
              </label>
            ))}
            <label className="flex items-start gap-3 rounded-xl border border-dashed border-line px-4 py-3 hover:bg-mist">
              <input type="radio" name="contrat" value="aucun" className="mt-1" />
              <span className="text-sm">Je ne sais pas / le contrat n’apparaît pas</span>
            </label>
            <div>
              <button type="submit" className="btn mt-3">
                Continuer
              </button>
            </div>
          </form>
        </EcCard>
      ) : (
        <EcCard
          title={contracts.length ? '2. Type de déclaration' : 'Type de déclaration'}
          actions={
            contracts.length > 1 ? (
              <Link href="/espace-client/sinistres/nouveau" className="link text-sm">
                Changer de contrat
              </Link>
            ) : undefined
          }
        >
          {chosen && <p className="mb-3 text-sm text-muted">Contrat : {contractLabel(chosen, contracts.find((c) => c.contract.id === chosen.id)?.productName)}</p>}
          {questionnaires.length === 0 ? (
            <EmptyState>
              Aucune déclaration en ligne n’est disponible pour ce contrat pour le moment. Contactez le cabinet, qui enregistrera votre sinistre.
            </EmptyState>
          ) : (
            <EcForm action={startClaimAction} submitLabel="Commencer la déclaration">
              <input type="hidden" name="contractId" value={chosen?.id ?? ''} />
              <fieldset className="grid gap-2">
                <legend className="sr-only">Type de déclaration</legend>
                {questionnaires.map((q, i) => (
                  <label key={q.id} className="flex items-start gap-3 rounded-xl border border-line px-4 py-3 hover:bg-mist">
                    <input type="radio" name="questionnaireId" value={q.id} required defaultChecked={questionnaires.length === 1 && i === 0} className="mt-1" />
                    <span>
                      <span className="font-semibold">{q.name}</span>
                      {q.description && <span className="block text-sm text-muted">{q.description}</span>}
                    </span>
                  </label>
                ))}
              </fieldset>
            </EcForm>
          )}
        </EcCard>
      )}
    </>
  );
}
