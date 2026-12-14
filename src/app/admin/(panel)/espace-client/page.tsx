import Link from 'next/link';
import { and, count, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { claimDocumentRequests, claimMessages, claims, clientAccounts, contracts, ecJobs, partners } from '@/lib/db/schema';
import { requireEc } from '@/lib/espace-client/server';
import { DECLARATION_STATE_LABELS, TRANSMISSION_STATE_LABELS } from '@/lib/espace-client/config';
import { Badge, Card, PageHeader, Table, td } from '@/components/admin/ui';

export const metadata = { title: 'Espace client' };

const dt = (d: Date | null) => (d ? d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

async function grouped(q: PromiseLike<{ k: string; n: number }[]>): Promise<Record<string, number>> {
  return Object.fromEntries((await q).map((r) => [r.k, r.n]));
}

export default async function EspaceClientDashboard() {
  await requireEc('ec:read');
  const [accounts, declaration, transmission, [{ n: contractCount }], [{ n: openRequests }], [{ n: unread }], jobs, [{ n: activePartners }], recent] = await Promise.all([
    grouped(db.select({ k: clientAccounts.status, n: count() }).from(clientAccounts).groupBy(clientAccounts.status)),
    grouped(db.select({ k: claims.declarationState, n: count() }).from(claims).groupBy(claims.declarationState)),
    grouped(db.select({ k: claims.transmissionState, n: count() }).from(claims).groupBy(claims.transmissionState)),
    db.select({ n: count() }).from(contracts),
    db.select({ n: count() }).from(claimDocumentRequests).where(eq(claimDocumentRequests.status, 'open')),
    db.select({ n: count() }).from(claimMessages).where(and(eq(claimMessages.author, 'client'), isNull(claimMessages.readByStaffAt))),
    grouped(db.select({ k: ecJobs.status, n: count() }).from(ecJobs).groupBy(ecJobs.status)),
    db.select({ n: count() }).from(partners).where(eq(partners.active, true)),
    db
      .select({ id: claims.id, reference: claims.reference, declarationState: claims.declarationState, transmissionState: claims.transmissionState, lastActivityAt: claims.lastActivityAt, email: clientAccounts.email })
      .from(claims)
      .innerJoin(clientAccounts, eq(clientAccounts.id, claims.clientId))
      .where(sql`${claims.declarationState} <> 'draft'`)
      .orderBy(desc(claims.lastActivityAt))
      .limit(10),
  ]);
  const toHandle = (transmission.failed ?? 0) + (transmission.uncertain ?? 0) + (transmission.manual ?? 0);
  const stats = [
    { label: 'Comptes actifs', value: accounts.active ?? 0, href: '/admin/espace-client/clients?statut=active' },
    { label: 'Comptes en attente d’activation', value: accounts.pending ?? 0, href: '/admin/espace-client/clients?statut=pending' },
    { label: 'Contrats', value: contractCount, href: '/admin/espace-client/contrats' },
    { label: 'Déclarations validées', value: declaration.validated ?? 0, href: '/admin/espace-client/sinistres' },
    { label: 'Brouillons en cours', value: declaration.draft ?? 0, href: '/admin/espace-client/sinistres?etat=draft' },
    { label: 'Transmissions à traiter', value: toHandle, href: '/admin/espace-client/sinistres?a_traiter=1', alert: toHandle > 0 },
    { label: 'Messages clients non lus', value: unread, href: '/admin/espace-client/sinistres?non_lus=1', alert: unread > 0 },
    { label: 'Pièces demandées en attente', value: openRequests, href: '/admin/espace-client/sinistres' },
    { label: 'Partenaires actifs', value: activePartners, href: '/admin/espace-client/partenaires' },
    { label: 'Tâches en échec', value: jobs.failed ?? 0, href: '/admin/espace-client/journaux', alert: (jobs.failed ?? 0) > 0 },
  ];
  return (
    <>
      <PageHeader title="Espace client" description="Comptes clients, contrats, déclarations de sinistre et échanges avec les partenaires." />
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {stats.map((s) => (
          <Link key={s.label} href={s.href} className={`rounded-2xl border bg-white p-4 hover:border-navy ${s.alert ? 'border-red-200' : 'border-line'}`}>
            <p className={`text-2xl font-black ${s.alert ? 'text-err' : ''}`}>{s.value}</p>
            <p className="text-sm text-muted">{s.label}</p>
          </Link>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <h2 className="mb-3 text-lg font-extrabold">Dernière activité</h2>
          <Table head={['Dossier', 'Client', 'Déclaration', 'Transmission', 'Activité']}>
            {recent.map((c) => (
              <tr key={c.id}>
                <td className={td}>
                  <Link className="link font-bold" href={`/admin/espace-client/sinistres/${c.id}`}>{c.reference}</Link>
                </td>
                <td className={td}>{c.email}</td>
                <td className={td}>{DECLARATION_STATE_LABELS[c.declarationState]}</td>
                <td className={td}>
                  <Badge tone={c.transmissionState === 'confirmed' ? 'bg-emerald-100 text-emerald-800' : ['failed', 'uncertain'].includes(c.transmissionState) ? 'bg-red-100 text-red-800' : undefined}>
                    {TRANSMISSION_STATE_LABELS[c.transmissionState]}
                  </Badge>
                </td>
                <td className={td}>{dt(c.lastActivityAt)}</td>
              </tr>
            ))}
            {!recent.length && (
              <tr>
                <td className={td} colSpan={5}>Aucune déclaration validée pour le moment.</td>
              </tr>
            )}
          </Table>
        </div>
        <Card title="Transmissions">
          <ul className="space-y-1 text-sm">
            {Object.entries(TRANSMISSION_STATE_LABELS).map(([k, label]) => (
              <li key={k} className="flex justify-between gap-3">
                <span>{label}</span>
                <span className="font-bold">{transmission[k] ?? 0}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">« Réception confirmée » n’est affiché qu’après un accusé de réception du partenaire (API ou confirmation saisie par le cabinet).</p>
        </Card>
      </div>
    </>
  );
}
