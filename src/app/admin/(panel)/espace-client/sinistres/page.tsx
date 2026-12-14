import Link from 'next/link';
import { and, desc, eq, exists, ilike, inArray, isNull, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db';
import { claimClientStatuses, claimMessages, claims, clientAccounts, partners } from '@/lib/db/schema';
import { requireEc } from '@/lib/espace-client/server';
import { DECLARATION_STATE_LABELS } from '@/lib/espace-client/config';
import { Badge, PageHeader, Table, td } from '@/components/admin/ui';
import { dateFr, TransmissionBadge } from '@/components/admin/espace-client/parts';

export const metadata = { title: 'Sinistres — Espace client' };

export default async function ClaimsPage({ searchParams }: PageProps<'/admin/espace-client/sinistres'>) {
  await requireEc('ec:read');
  const sp = await searchParams;
  const q = typeof sp.q === 'string' ? sp.q.trim().slice(0, 100) : '';
  const etat = typeof sp.etat === 'string' && sp.etat in DECLARATION_STATE_LABELS ? (sp.etat as keyof typeof DECLARATION_STATE_LABELS) : null;
  const aTraiter = sp.a_traiter === '1';
  const nonLus = sp.non_lus === '1';
  const where: SQL[] = [];
  // Par défaut, les brouillons ne sont pas listés (ils appartiennent encore au client).
  where.push(etat ? eq(claims.declarationState, etat) : inArray(claims.declarationState, ['validated', 'abandoned']));
  if (q) where.push(ilike(claims.reference, `%${q}%`));
  if (aTraiter) where.push(inArray(claims.transmissionState, ['failed', 'uncertain', 'manual']), isNull(claims.closedAt));
  if (nonLus)
    where.push(
      exists(
        db
          .select({ x: claimMessages.id })
          .from(claimMessages)
          .where(and(eq(claimMessages.claimId, claims.id), eq(claimMessages.author, 'client'), isNull(claimMessages.readByStaffAt))),
      ),
    );
  const rows = await db
    .select({ c: claims, email: clientAccounts.email, partner: partners.name, clientStatus: claimClientStatuses.label })
    .from(claims)
    .innerJoin(clientAccounts, eq(clientAccounts.id, claims.clientId))
    .leftJoin(partners, eq(partners.id, claims.partnerId))
    .leftJoin(claimClientStatuses, eq(claimClientStatuses.id, claims.clientStatusId))
    .where(and(...where))
    .orderBy(desc(claims.lastActivityAt))
    .limit(300);
  const filters = [
    { href: '/admin/espace-client/sinistres', label: 'Déclarations validées', active: !etat && !aTraiter && !nonLus },
    { href: '/admin/espace-client/sinistres?a_traiter=1', label: 'Transmissions à traiter', active: aTraiter },
    { href: '/admin/espace-client/sinistres?non_lus=1', label: 'Messages non lus', active: nonLus },
    { href: '/admin/espace-client/sinistres?etat=draft', label: 'Brouillons', active: etat === 'draft' },
  ];
  return (
    <>
      <PageHeader title="Sinistres" description="Déclarations des clients, transmissions aux partenaires et échanges." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {filters.map((f) => (
          <Link key={f.href} href={f.href} className={`rounded-full border px-3 py-1 text-sm font-semibold ${f.active ? 'border-navy bg-navy text-white' : 'border-line bg-white text-navy'}`}>
            {f.label}
          </Link>
        ))}
        <form className="ml-auto flex gap-2">
          <input name="q" defaultValue={q} placeholder="Référence" className="field-input max-w-[12rem]" aria-label="Référence" />
          <button className="btn-secondary btn-sm">Rechercher</button>
        </form>
      </div>
      <Table head={['Dossier', 'Client', 'Partenaire', 'Déclaration', 'Transmission', 'Statut partenaire', 'Statut client', 'Activité']}>
        {rows.map(({ c, email, partner, clientStatus }) => (
          <tr key={c.id}>
            <td className={td}>
              <Link className="link font-bold" href={`/admin/espace-client/sinistres/${c.id}`}>{c.reference}</Link>
              {c.closedAt && <Badge>Clôturé</Badge>}
            </td>
            <td className={td}>{email}</td>
            <td className={td}>{partner ?? '—'}</td>
            <td className={td}>{DECLARATION_STATE_LABELS[c.declarationState]}</td>
            <td className={td}>
              <TransmissionBadge state={c.transmissionState} />
            </td>
            <td className={td}>{c.partnerStatusLabel ?? c.partnerStatusCode ?? '—'}</td>
            <td className={td}>{clientStatus ?? '—'}</td>
            <td className={td}>{dateFr(c.lastActivityAt)}</td>
          </tr>
        ))}
        {!rows.length && (
          <tr>
            <td className={td} colSpan={8}>Aucun dossier.</td>
          </tr>
        )}
      </Table>
    </>
  );
}
