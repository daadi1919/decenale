import Link from 'next/link';
import { requireVeille } from '@/lib/veille/server';
import { dashboardStats } from '@/lib/veille/queries';
import { eventLabel } from '@/lib/veille/types';
import { LEAD_ORIGIN_LABELS } from '@/lib/leads/status';
import { Badge, Card, Empty, PageHeader } from '@/components/admin/ui';

const fmt = (d: Date | null) => (d ? d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

function Stat({ label, value, href }: { label: string; value: number; href?: string }) {
  const body = (
    <>
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-3xl font-black">{value.toLocaleString('fr-FR')}</p>
    </>
  );
  return href ? (
    <Link href={href} className="rounded-2xl border border-line bg-white p-5 hover:border-navy">
      {body}
    </Link>
  ) : (
    <div className="rounded-2xl border border-line bg-white p-5">{body}</div>
  );
}

export default async function VeilleDashboard() {
  await requireVeille('veille:read');
  const s = await dashboardStats();
  const empty = s.campaignsActive === 0 && s.companies === 0;

  return (
    <>
      <PageHeader
        title="Veille et prospection"
        description="Détection d’entreprises et d’événements depuis les sources publiques, qualification et transfert des prospects sortants vers les demandes."
      />
      {empty && (
        <Card title="Premiers pas" className="mb-6">
          <p className="text-sm text-muted">Le module ne contient aucune configuration métier : tout se paramètre ici, sans modification du code.</p>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
            <li>
              <Link className="link" href="/admin/veille/sources">Sources et API</Link> : activez les sources souhaitées et renseignez les identifiants éventuels.
            </li>
            <li>
              <Link className="link" href="/admin/veille/naf">Codes NAF</Link> : importez une nomenclature (fichier officiel de l’INSEE) puis choisissez les codes surveillés.
            </li>
            <li>
              <Link className="link" href="/admin/veille/groupes">Groupes</Link> (facultatif) : regroupez des codes NAF.
            </li>
            <li>
              <Link className="link" href="/admin/veille/campagnes">Campagnes</Link> : définissez codes, zones, événements, calendrier et enrichissement.
            </li>
            <li>
              <Link className="link" href="/admin/veille/parametres">Paramètres</Link> : priorités, statuts, critères de scoring et droits des rôles.
            </li>
          </ol>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Entreprises suivies" value={s.companies} href="/admin/veille/entreprises" />
        <Stat label="Nouvelles entreprises (7 j)" value={s.companies7} href="/admin/veille/entreprises" />
        <Stat label="Événements détectés (7 j)" value={s.events7} href="/admin/veille/evenements" />
        <Stat label="Opportunités à traiter" value={s.opportunitiesOpen} href="/admin/veille/opportunites?transfert=not_transferred" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Demandes : entrantes et sortantes">
          <p className="mb-3 text-sm text-muted">Les prospects issus de la veille restent identifiés comme sortants : ils ne sont jamais présentés comme des demandes spontanées.</p>
          <dl className="grid grid-cols-2 gap-4">
            <div>
              <dt className="text-sm text-muted">{LEAD_ORIGIN_LABELS.inbound}</dt>
              <dd className="text-2xl font-black">
                <Link className="hover:underline" href="/admin/demandes?origine=inbound">{s.inbound.toLocaleString('fr-FR')}</Link>
              </dd>
            </div>
            <div>
              <dt className="text-sm text-muted">{LEAD_ORIGIN_LABELS.outbound}</dt>
              <dd className="text-2xl font-black">
                <Link className="hover:underline" href="/admin/demandes?origine=outbound">{s.outbound.toLocaleString('fr-FR')}</Link>
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-sm text-muted">
            Opportunités : {s.opportunities.toLocaleString('fr-FR')} au total, dont {s.transferred.toLocaleString('fr-FR')} transmises aux demandes.
          </p>
        </Card>

        <Card title="Exécution">
          <ul className="grid gap-2 text-sm">
            <li>Campagnes actives : <strong>{s.campaignsActive}</strong></li>
            <li>
              Tâches en attente ou en cours : <strong>{s.activeJobs}</strong>
            </li>
            <li>
              Tâches en échec (7 j) :{' '}
              {s.failedJobs > 0 ? (
                <Link className="font-bold text-err hover:underline" href="/admin/veille/journaux?statut=failed">{s.failedJobs}</Link>
              ) : (
                <strong>0</strong>
              )}
            </li>
          </ul>
          <h3 className="mt-4 mb-2 text-sm font-bold">Sources</h3>
          {s.sources.length === 0 ? (
            <p className="text-sm text-muted">Aucune source configurée.</p>
          ) : (
            <ul className="grid gap-1 text-sm">
              {s.sources.map((src) => (
                <li key={src.key} className="flex flex-wrap items-center gap-2">
                  <Badge tone={src.enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}>{src.enabled ? 'Active' : 'Inactive'}</Badge>
                  <span className="font-semibold">{src.name}</span>
                  <span className="text-muted">dernier succès : {fmt(src.lastSuccessAt)}</span>
                  {src.lastErrorAt && (!src.lastSuccessAt || src.lastErrorAt > src.lastSuccessAt) && <span className="text-err">erreur : {src.lastError}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Derniers événements" className="mt-6">
        {s.recentEvents.length === 0 ? (
          <Empty>Aucun événement détecté pour l’instant.</Empty>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {s.recentEvents.map(({ e, company }) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <Badge>{eventLabel(e.type)}</Badge>{' '}
                  <Link className="font-semibold text-navy hover:underline" href={`/admin/veille/entreprises/${e.companyId}`}>{company ?? '—'}</Link>
                  {e.summary && <span className="text-muted"> · {e.summary}</span>}
                </span>
                <span className="text-muted">{fmt(e.detectedAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
