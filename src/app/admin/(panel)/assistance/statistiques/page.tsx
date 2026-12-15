import Link from 'next/link';
import { requireChat } from '@/lib/assistance/server';
import { assistanceStats, duration, pct } from '@/lib/assistance/admin-queries';
import { handoffLabel } from '@/lib/assistance/config';
import { Card, Empty, PageHeader, Table, td } from '@/components/admin/ui';

export const metadata = { title: 'Statistiques – Assistance' };
const PERIODS = [7, 30, 90, 365];

function Stat({ label, value, method }: { label: string; value: string | number; method: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <p className="text-xs font-semibold text-muted">{label}</p>
      <p className="mt-1 font-display text-2xl font-extrabold text-navy">{value}</p>
      <p className="mt-1 text-[11px] text-muted">{method}</p>
    </div>
  );
}

export default async function StatsPage({ searchParams }: PageProps<'/admin/assistance/statistiques'>) {
  await requireChat('chat:stats');
  const sp = await searchParams;
  const days = PERIODS.includes(Number(sp.jours)) ? Number(sp.jours) : 30;
  const s = await assistanceStats(days);
  const b = s.base;
  const max = Math.max(1, ...s.perDay.map((d) => d.n));
  return (
    <>
      <PageHeader title="Statistiques" description="Indicateurs calculés à partir des conversations ouvertes pendant la période. Aucun chiffre n’est estimé : un indicateur sans donnée affiche « — »." />
      <nav className="mb-5 flex gap-2" aria-label="Période">
        {PERIODS.map((p) => (
          <Link key={p} href={`?jours=${p}`} aria-current={p === days ? 'page' : undefined} className="rounded-full border border-line bg-white px-3 py-1 text-sm aria-[current=page]:border-navy aria-[current=page]:bg-navy aria-[current=page]:text-white">
            {p} jours
          </Link>
        ))}
      </nav>
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Conversations" value={b.total} method={`Ouvertes sur la période (site : ${b.publicN}, espace client : ${b.clientN}).`} />
        <Stat label="Engagées" value={b.engaged} method="Au moins un message de l’utilisateur." />
        <Stat label="Traitées sans conseiller" value={pct(b.auto, b.engaged)} method={`${b.auto} conversations engagées sans aucun transfert / conversations engagées.`} />
        <Stat label="Taux de transfert" value={pct(b.handed, b.engaged)} method={`${b.handed} conversations avec au moins un transfert / conversations engagées.`} />
        <Stat label="Délai de première réponse humaine" value={duration(b.firstResp)} method="Moyenne de (première réponse d’un conseiller − demande de transfert)." />
        <Stat label="Durée de résolution" value={duration(b.resolution)} method="Moyenne de (résolution − ouverture) des conversations résolues." />
        <Stat label="Utilité des réponses" value={pct(s.feedback.helpful, s.feedback.helpful + s.feedback.unhelpful)} method={`${s.feedback.helpful} avis « utile » / ${s.feedback.helpful + s.feedback.unhelpful} avis exprimés.`} />
        <Stat label="Satisfaction" value={b.satisfaction ? `${Number(b.satisfaction).toFixed(1).replace('.', ',')} / 5` : '—'} method={`Moyenne de ${b.satisfactionN} note(s) laissée(s) par les utilisateurs.`} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Conversations par jour">
          {s.perDay.length === 0 ? (
            <Empty>Aucune donnée.</Empty>
          ) : (
            <ul className="grid gap-1 text-xs">
              {s.perDay.map((d) => (
                <li key={d.day} className="grid grid-cols-[80px_1fr_60px] items-center gap-2">
                  <span className="text-muted">{new Date(d.day).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })}</span>
                  <span className="relative h-3 rounded bg-mist" role="img" aria-label={`${d.n} conversations dont ${d.handed} transférées`}>
                    <span className="absolute inset-y-0 left-0 rounded bg-sky-strong" style={{ width: `${(100 * d.n) / max}%` }} />
                    <span className="absolute inset-y-0 left-0 rounded bg-navy" style={{ width: `${(100 * d.handed) / max}%` }} />
                  </span>
                  <span className="text-right">
                    {d.n} ({d.handed})
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[11px] text-muted">Barre claire : conversations ; barre foncée et nombre entre parenthèses : conversations transférées.</p>
        </Card>
        <Card title="Motifs de transfert">
          {s.reasons.length === 0 ? (
            <Empty>Aucun transfert.</Empty>
          ) : (
            <ul className="grid gap-1 text-sm">
              {s.reasons.map((r) => (
                <li key={r.reason ?? 'x'} className="flex justify-between gap-2">
                  <span>{handoffLabel(r.reason) || 'Non précisé'}</span>
                  <span className="font-semibold">{r.n}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Réponses automatiques les plus utilisées">
          {s.intents.length === 0 ? (
            <Empty>Aucune réponse automatique.</Empty>
          ) : (
            <ul className="grid gap-1 text-sm">
              {s.intents.map((i) => (
                <li key={`${i.knowledgeId}`} className="flex justify-between gap-2">
                  <span>{i.title}</span>
                  <span className="font-semibold">{i.n}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[11px] text-muted">
            Questions non résolues en attente : <Link href="/admin/assistance/apprentissage" className="link">{s.unresolved}</Link>
          </p>
        </Card>
        <Card title="Par collaborateur">
          {s.agents.length === 0 ? (
            <Empty>Aucune conversation affectée.</Empty>
          ) : (
            <Table head={['Collaborateur', 'Affectées', 'Résolues']}>
              {s.agents.map((a) => (
                <tr key={a.name}>
                  <td className={td}>{a.name}</td>
                  <td className={td}>{a.handled}</td>
                  <td className={td}>{a.resolved}</td>
                </tr>
              ))}
            </Table>
          )}
          <p className="mt-2 text-[11px] text-muted">Affectation actuelle de chaque conversation ouverte sur la période (une conversation réaffectée compte pour son dernier collaborateur).</p>
        </Card>
      </div>
    </>
  );
}
