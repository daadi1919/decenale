/** Éléments partagés des pages du back-office de l'espace client (composants serveur). */
import { ActionForm } from '@/components/admin/ActionForm';
import { RunButton } from '@/components/admin/veille/parts';
import { Badge, Table, td } from '@/components/admin/ui';
import { archiveFile, setFileVisibility, uploadDocument } from '@/lib/espace-client/actions/admin-clients';
import { FILE_KIND_LABELS, formatBytes, TRANSMISSION_STATE_LABELS } from '@/lib/espace-client/config';
import type { ClientFile } from '@/lib/db/schema';

export const dateFr = (d: Date | string | null | undefined, withTime = true) => {
  if (!d) return '—';
  const v = typeof d === 'string' ? new Date(d) : d;
  return withTime ? v.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : v.toLocaleDateString('fr-FR');
};

export function TransmissionBadge({ state }: { state: string }) {
  const tone =
    state === 'confirmed'
      ? 'bg-emerald-100 text-emerald-800'
      : state === 'failed' || state === 'uncertain'
        ? 'bg-red-100 text-red-800'
        : state === 'manual' || state === 'pending' || state === 'sending'
          ? 'bg-amber-100 text-amber-800'
          : undefined;
  return <Badge tone={tone}>{TRANSMISSION_STATE_LABELS[state as keyof typeof TRANSMISSION_STATE_LABELS] ?? state}</Badge>;
}

/** Dépôt d'un document par le cabinet, rattaché à un client, une entreprise, un contrat ou un sinistre. */
export function DocumentUploadForm({ clientId, companyId, contractId, claimId, defaultKind = 'contract_document' }: { clientId?: string | null; companyId?: string | null; contractId?: string | null; claimId?: string | null; defaultKind?: string }) {
  return (
    <ActionForm action={uploadDocument} submitLabel="Ajouter le document" resetOnSuccess>
      {clientId && <input type="hidden" name="clientId" value={clientId} />}
      {companyId && <input type="hidden" name="companyId" value={companyId} />}
      {contractId && <input type="hidden" name="contractId" value={contractId} />}
      {claimId && <input type="hidden" name="claimId" value={claimId} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="field-label">Fichier (4 Mo maximum)</span>
          <input type="file" name="file" required className="field-input" />
        </label>
        <label className="block">
          <span className="field-label">Type</span>
          <select name="kind" defaultValue={defaultKind} className="field-input">
            <option value="contract_document">{FILE_KIND_LABELS.contract_document}</option>
            <option value="attestation">{FILE_KIND_LABELS.attestation}</option>
            <option value="claim_document">{FILE_KIND_LABELS.claim_document}</option>
            <option value="other">{FILE_KIND_LABELS.other}</option>
          </select>
        </label>
        <label className="block">
          <span className="field-label">Titre</span>
          <input name="title" className="field-input" />
        </label>
        <label className="block">
          <span className="field-label">Valable du</span>
          <input type="date" name="validFrom" className="field-input" />
        </label>
        <label className="block">
          <span className="field-label">au</span>
          <input type="date" name="validUntil" className="field-input" />
        </label>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="visibleToClient" defaultChecked /> Visible par le client
        </label>
      </div>
    </ActionForm>
  );
}

const DELIVERY_LABELS: Record<string, string> = { pending: 'En attente', sent: 'Transmis', failed: 'Échec', unsupported: 'Sans API (cabinet)' };

export function FilesTable({ files, canEdit }: { files: ClientFile[]; canEdit: boolean }) {
  if (!files.length) return <p className="text-sm text-muted">Aucun document.</p>;
  return (
    <Table head={['Document', 'Type', 'Déposé par', 'Client', 'Partenaire', '']}>
      {files.map((f) => (
        <tr key={f.id}>
          <td className={td}>
            <a className="link font-bold" href={`/admin/espace-client/fichiers/${f.id}`} target="_blank" rel="noopener">
              {f.title || f.filename}
            </a>
            <span className="block text-xs text-muted">
              {formatBytes(f.size)} · {dateFr(f.createdAt)}
              {f.validUntil ? ` · valable jusqu’au ${dateFr(f.validUntil, false)}` : ''}
            </span>
          </td>
          <td className={td}>{FILE_KIND_LABELS[f.kind]}</td>
          <td className={td}>{f.uploadedBy === 'staff' ? 'Cabinet' : f.uploadedBy === 'client' ? 'Client' : f.uploadedBy === 'partner' ? 'Partenaire' : f.uploadedBy}</td>
          <td className={td}>{f.visibleToClient ? 'Visible' : <Badge>Masqué</Badge>}</td>
          <td className={td}>
            {f.partnerDelivery === 'none' ? '—' : <Badge tone={f.partnerDelivery === 'sent' ? 'bg-emerald-100 text-emerald-800' : f.partnerDelivery === 'failed' ? 'bg-red-100 text-red-800' : undefined}>{DELIVERY_LABELS[f.partnerDelivery] ?? f.partnerDelivery}</Badge>}
            {f.partnerDeliveryError && <span className="block text-xs text-err">{f.partnerDeliveryError}</span>}
          </td>
          <td className={`${td} whitespace-nowrap`}>
            {canEdit && (
              <span className="flex flex-col items-start gap-1">
                <RunButton action={setFileVisibility.bind(null, f.id, !f.visibleToClient)} className="link text-sm">
                  {f.visibleToClient ? 'Masquer au client' : 'Rendre visible'}
                </RunButton>
                {f.uploadedBy === 'staff' && (
                  <RunButton action={archiveFile.bind(null, f.id)} className="text-sm text-err underline">
                    Retirer
                  </RunButton>
                )}
              </span>
            )}
          </td>
        </tr>
      ))}
    </Table>
  );
}

type Opt = { id: string; label: string };

/** Champs d'un contrat saisi par le cabinet : rien n'est pré-rempli, les garanties sont recopiées du contrat. */
export function ContractFields({
  contract,
  companies,
  clients,
  partners,
  products,
  defaults = {},
}: {
  contract?: {
    id: string;
    companyId: string;
    clientId: string | null;
    partnerId: string | null;
    productId: string | null;
    externalId: string | null;
    number: string | null;
    insurerName: string | null;
    productLabel: string | null;
    contractType: string | null;
    status: string | null;
    effectiveDate: string | null;
    expiryDate: string | null;
    activities: string[];
    guarantees: { label: string; ceiling?: string | null; deductible?: string | null }[];
  } | null;
  companies: Opt[];
  clients: Opt[];
  partners: Opt[];
  products: Opt[];
  defaults?: { companyId?: string; clientId?: string };
}) {
  const k = contract;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {k && <input type="hidden" name="id" value={k.id} />}
      <label className="block">
        <span className="field-label">Entreprise assurée</span>
        <select name="companyId" required defaultValue={k?.companyId ?? defaults.companyId ?? ''} className="field-input">
          <option value="">Choisir…</option>
          {companies.map((o) => (
            <option key={o.id} value={o.id}>{o.label}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="field-label">Compte client (facultatif)</span>
        <select name="clientId" defaultValue={k?.clientId ?? defaults.clientId ?? ''} className="field-input">
          <option value="">— Tous les utilisateurs de l’entreprise —</option>
          {clients.map((o) => (
            <option key={o.id} value={o.id}>{o.label}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="field-label">Partenaire</span>
        <select name="partnerId" defaultValue={k?.partnerId ?? ''} className="field-input">
          <option value="">— Aucun —</option>
          {partners.map((o) => (
            <option key={o.id} value={o.id}>{o.label}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="field-label">Produit du partenaire</span>
        <select name="productId" defaultValue={k?.productId ?? ''} className="field-input">
          <option value="">— Aucun —</option>
          {products.map((o) => (
            <option key={o.id} value={o.id}>{o.label}</option>
          ))}
        </select>
      </label>
      {(
        [
          ['number', 'Numéro de contrat', k?.number],
          ['externalId', 'Identifiant chez le partenaire', k?.externalId],
          ['insurerName', 'Assureur', k?.insurerName],
          ['productLabel', 'Libellé du produit', k?.productLabel],
          ['contractType', 'Type de contrat', k?.contractType],
          ['status', 'Statut', k?.status],
        ] as const
      ).map(([name, label, value]) => (
        <label key={name} className="block">
          <span className="field-label">{label}</span>
          <input name={name} defaultValue={value ?? ''} className="field-input" />
        </label>
      ))}
      <label className="block">
        <span className="field-label">Date d’effet</span>
        <input type="date" name="effectiveDate" defaultValue={k?.effectiveDate ?? ''} className="field-input" />
      </label>
      <label className="block">
        <span className="field-label">Date d’échéance</span>
        <input type="date" name="expiryDate" defaultValue={k?.expiryDate ?? ''} className="field-input" />
      </label>
      <label className="block sm:col-span-2">
        <span className="field-label">Activités garanties (une par ligne)</span>
        <textarea name="activities" rows={3} defaultValue={k?.activities.join('\n') ?? ''} className="field-input" />
      </label>
      <label className="block sm:col-span-2">
        <span className="field-label">Garanties (une par ligne : libellé | plafond | franchise)</span>
        <textarea
          name="guarantees"
          rows={4}
          defaultValue={k?.guarantees.map((x) => [x.label, x.ceiling ?? '', x.deductible ?? ''].join(' | ')).join('\n') ?? ''}
          className="field-input font-mono text-sm"
        />
        <span className="mt-1 block text-xs text-muted">À recopier strictement depuis les conditions du contrat ; laissez vide plutôt que d’estimer.</span>
      </label>
    </div>
  );
}
