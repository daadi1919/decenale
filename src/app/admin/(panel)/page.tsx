import Link from 'next/link';
import { and, count, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { leads } from '@/lib/db/schema';
import { requireUser } from '@/lib/auth/session';
import { can } from '@/lib/auth/permissions';
import { getSettings } from '@/lib/content/queries';
import { LEAD_STATUSES, LEAD_TYPE_LABELS, statusLabel, statusTone } from '@/lib/leads/status';
import { Badge, Card, PageHeader } from '@/components/admin/ui';

export default async function Dashboard(props: PageProps<'/admin'>) {
  const user = await requireUser();
  const refused = (await props.searchParams).refus;
  const settings = await getSettings();
  const showLeads = can(user.role, 'leads:read');

  const checks: { ok: boolean; label: string; href?: string }[] = [
    { ok: Boolean(settings.legal.companyName && settings.legal.siren && settings.legal.address), label: 'Identité légale de l’entreprise renseignée', href: '/admin/parametres?groupe=legal' },
    { ok: Boolean(settings.legal.orias), label: 'Numéro ORIAS renseigné', href: '/admin/parametres?groupe=legal' },
    { ok: Boolean(settings.legal.complaintsContact && settings.legal.mediatorName), label: 'Réclamations et médiateur renseignés', href: '/admin/parametres?groupe=legal' },
    { ok: Boolean(settings.legal.hostName), label: 'Hébergeur indiqué dans les mentions légales', href: '/admin/parametres?groupe=legal' },
    { ok: Boolean(settings.contact.phone || settings.contact.email), label: 'Coordonnées de contact', href: '/admin/parametres?groupe=contact' },
    { ok: settings.seo.allowIndexing, label: 'Indexation par les moteurs de recherche activée', href: '/admin/parametres?groupe=seo' },
    { ok: Boolean(process.env.BLOB_READ_WRITE_TOKEN), label: 'Stockage des médias (Vercel Blob) configuré' },
    { ok: Boolean(process.env.RESEND_API_KEY && process.env.NOTIFY_FROM_EMAIL && settings.quote.notifyEmails), label: 'Notifications e-mail des nouvelles demandes', href: '/admin/parametres?groupe=quote' },
    { ok: Boolean(process.env.CRON_SECRET), label: 'Purge RGPD automatique (CRON_SECRET)' },
  ];

  let stats: { total: number; week: number; fresh: number } | null = null;
  let byStatus: { status: string; n: number }[] = [];
  let latest: (typeof leads.$inferSelect)[] = [];
  if (showLeads) {
    const inbound = eq(leads.origin, 'inbound');
    const [total, week, byS, last] = await Promise.all([
      // Indicateurs des demandes entrantes : les prospects sortants de la veille ont leur propre tableau de bord.
      db.select({ n: count() }).from(leads).where(inbound).then((r) => r[0]?.n ?? 0),
      db.select({ n: count() }).from(leads).where(and(inbound, gte(leads.createdAt, sql`now() - interval '7 days'`))).then((r) => r[0]?.n ?? 0),
      db.select({ status: leads.status, n: count() }).from(leads).where(inbound).groupBy(leads.status),
      db.select().from(leads).where(inbound).orderBy(desc(leads.createdAt)).limit(6),
    ]);
    stats = { total, week, fresh: byS.find((x) => x.status === 'new')?.n ?? 0 };
    byStatus = byS;
    latest = last;
  }

  return (
    <>
      <PageHeader title={`Bonjour ${user.name.split(' ')[0]}`} description="Vue d’ensemble du site et des demandes." />
      {refused && <p role="alert" className="mb-4 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">Cette section n’est pas accessible avec votre rôle.</p>}
      {stats && (
        <div className="mb-5 grid gap-4 sm:grid-cols-3">
          {[
            { label: 'Nouvelles demandes à traiter', value: stats.fresh, href: '/admin/demandes?statut=new&origine=inbound' },
            { label: 'Demandes sur 7 jours', value: stats.week, href: '/admin/demandes?origine=inbound' },
            { label: 'Demandes au total', value: stats.total, href: '/admin/demandes?origine=inbound' },
          ].map((k) => (
            <Link key={k.label} href={k.href} className="rounded-2xl border border-line bg-white p-5 hover:border-brand">
              <p className="font-display text-4xl font-black text-navy">{k.value}</p>
              <p className="mt-1 text-sm text-muted">{k.label}</p>
            </Link>
          ))}
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        {showLeads && (
          <Card title="Dernières demandes" actions={<Link href="/admin/demandes" className="link text-sm">Tout voir</Link>}>
            {latest.length === 0 ? (
              <p className="text-muted">Aucune demande pour l’instant.</p>
            ) : (
              <ul className="divide-y divide-line">
                {latest.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <Link href={`/admin/demandes/${l.id}`} className="min-w-0 hover:underline">
                      <span className="block truncate font-bold text-navy">{l.companyName ?? ([l.firstName, l.lastName].filter(Boolean).join(' ') || l.reference)}</span>
                      <span className="text-xs text-muted">{LEAD_TYPE_LABELS[l.type]} · {l.createdAt.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                    </Link>
                    <Badge tone={statusTone(l.status)}>{statusLabel(l.status)}</Badge>
                  </li>
                ))}
              </ul>
            )}
            {byStatus.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-1.5 border-t border-line pt-3">
                {LEAD_STATUSES.filter((s) => byStatus.some((b) => b.status === s.value)).map((s) => (
                  <Link key={s.value} href={`/admin/demandes?statut=${s.value}`}>
                    <Badge tone={s.tone}>{s.label} : {byStatus.find((b) => b.status === s.value)?.n}</Badge>
                  </Link>
                ))}
              </div>
            )}
          </Card>
        )}
        <Card title="Mise en ligne : points à vérifier">
          <ul className="grid gap-2 text-sm">
            {checks.map((c) => (
              <li key={c.label} className="flex items-start gap-2">
                <span aria-hidden="true" className={`mt-0.5 grid size-5 flex-none place-items-center rounded-full text-xs font-black text-white ${c.ok ? 'bg-ok' : 'bg-amber-500'}`}>{c.ok ? '✓' : '!'}</span>
                <span>
                  <span className="sr-only">{c.ok ? 'Fait : ' : 'À faire : '}</span>
                  {c.href && can(user.role, 'settings:write') ? <Link href={c.href} className="hover:underline">{c.label}</Link> : c.label}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
