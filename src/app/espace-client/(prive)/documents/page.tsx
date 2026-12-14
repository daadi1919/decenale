import { requireClient } from '@/lib/espace-client/client-auth';
import { clientDocuments } from '@/lib/espace-client/queries';
import { FILE_KIND_LABELS, formatBytes } from '@/lib/espace-client/config';
import { EcTitle, EmptyState, Pill, dateFr } from '@/components/espace-client/ui';

export const metadata = { title: 'Mes documents' };

const ORIGIN: Record<string, string> = { client: 'Envoyé par vous', staff: 'Ajouté par le cabinet', partner: 'Transmis par le partenaire' };

export default async function DocumentsPage() {
  const me = await requireClient();
  const list = await clientDocuments(me.id);
  return (
    <>
      <EcTitle title="Mes documents" intro="Documents contractuels, attestations et pièces de vos déclarations." />
      {list.length === 0 ? (
        <EmptyState>Aucun document pour le moment.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead className="bg-mist text-xs text-muted uppercase">
              <tr>
                <th className="px-4 py-3">Document</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Origine</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.map((f) => (
                <tr key={f.id}>
                  <td className="px-4 py-3">
                    <a href={`/espace-client/fichiers/${f.id}`} target="_blank" rel="noopener" className="font-semibold text-navy hover:underline">
                      {f.title || f.filename}
                    </a>
                    <span className="block text-xs text-muted">{formatBytes(f.size)}</span>
                  </td>
                  <td className="px-4 py-3">
                    <Pill>{FILE_KIND_LABELS[f.kind]}</Pill>
                  </td>
                  <td className="px-4 py-3 text-muted">{ORIGIN[f.uploadedBy] ?? ''}</td>
                  <td className="px-4 py-3 text-muted">{dateFr(f.createdAt)}</td>
                  <td className="px-4 py-3 text-right">
                    <a href={`/espace-client/fichiers/${f.id}?telecharger`} className="link">
                      Télécharger
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
