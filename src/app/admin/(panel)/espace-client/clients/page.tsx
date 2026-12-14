import Link from 'next/link';
import { and, desc, eq, ilike, or, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db';
import { clientAccounts, insuredCompanies, leads } from '@/lib/db/schema';
import { hasEc, requireEc } from '@/lib/espace-client/server';
import { createClientAccount } from '@/lib/espace-client/actions/admin-clients';
import { ActionForm } from '@/components/admin/ActionForm';
import { Badge, Card, PageHeader, Table, td } from '@/components/admin/ui';
import { z } from 'zod';
import { CLIENT_STATUS_LABELS } from '@/lib/espace-client/config';

export const metadata = { title: 'Clients — Espace client' };

const STATUS_LABELS = CLIENT_STATUS_LABELS;

export default async function ClientsPage({ searchParams }: PageProps<'/admin/espace-client/clients'>) {
  const user = await requireEc('ec:read');
  const sp = await searchParams;
  const q = typeof sp.q === 'string' ? sp.q.trim().slice(0, 100) : '';
  const statut = typeof sp.statut === 'string' && sp.statut in STATUS_LABELS ? (sp.statut as 'pending' | 'active' | 'suspended') : null;
  const leadId = typeof sp.lead === 'string' && z.uuid().safeParse(sp.lead).success ? sp.lead : null;
  const where: SQL[] = [];
  if (statut) where.push(eq(clientAccounts.status, statut));
  if (q) where.push(or(ilike(clientAccounts.email, `%${q}%`), ilike(clientAccounts.lastName, `%${q}%`), ilike(clientAccounts.firstName, `%${q}%`))!);
  const [rows, companies, lead, canEdit] = await Promise.all([
    db.select().from(clientAccounts).where(where.length ? and(...where) : undefined).orderBy(desc(clientAccounts.createdAt)).limit(200),
    db.select({ id: insuredCompanies.id, name: insuredCompanies.name, siren: insuredCompanies.siren }).from(insuredCompanies).orderBy(insuredCompanies.name).limit(1000),
    leadId ? db.select().from(leads).where(eq(leads.id, leadId)).then((r) => r[0] ?? null) : null,
    hasEc(user, 'ec:clients'),
  ]);
  return (
    <>
      <PageHeader title="Clients" description="Comptes de l’espace client, distincts des comptes du personnel. Un prospect ne devient client que par création explicite d’un compte." />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <input name="q" defaultValue={q} placeholder="Nom ou e-mail" className="field-input max-w-xs" aria-label="Rechercher" />
        <select name="statut" defaultValue={statut ?? ''} className="field-input max-w-xs" aria-label="Statut">
          <option value="">Tous les statuts</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </select>
        <button className="btn-secondary btn-sm">Filtrer</button>
      </form>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Table head={['Client', 'E-mail', 'Statut', 'Dernière connexion']}>
            {rows.map((c) => (
              <tr key={c.id}>
                <td className={td}>
                  <Link className="link font-bold" href={`/admin/espace-client/clients/${c.id}`}>
                    {[c.firstName, c.lastName].filter(Boolean).join(' ') || '—'}
                  </Link>
                </td>
                <td className={td}>{c.email}</td>
                <td className={td}>
                  <Badge tone={STATUS_LABELS[c.status]?.tone}>{STATUS_LABELS[c.status]?.label ?? c.status}</Badge>
                </td>
                <td className={td}>{c.lastLoginAt ? c.lastLoginAt.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—'}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td className={td} colSpan={4}>Aucun compte client.</td>
              </tr>
            )}
          </Table>
        </div>
        {canEdit && (
          <Card title="Créer un compte client">
            {lead && (
              <p className="mb-3 rounded-xl bg-mist p-3 text-sm">
                Rapprochement avec la demande <strong>{lead.reference}</strong> : les champs sont pré-remplis, vérifiez-les avant de créer le compte.
              </p>
            )}
            <ActionForm action={createClientAccount} submitLabel="Créer le compte" redirectTo="/admin/espace-client/clients">
              {lead && <input type="hidden" name="leadId" value={lead.id} />}
              <div className="space-y-3">
                <label className="block">
                  <span className="field-label">E-mail</span>
                  <input name="email" type="email" required defaultValue={lead?.email ?? ''} className="field-input" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="field-label">Prénom</span>
                    <input name="firstName" required defaultValue={lead?.firstName ?? ''} className="field-input" />
                  </label>
                  <label className="block">
                    <span className="field-label">Nom</span>
                    <input name="lastName" required defaultValue={lead?.lastName ?? ''} className="field-input" />
                  </label>
                </div>
                <label className="block">
                  <span className="field-label">Téléphone</span>
                  <input name="phone" defaultValue={lead?.phone ?? ''} className="field-input" />
                </label>
                <label className="block">
                  <span className="field-label">Entreprise assurée existante</span>
                  <select name="companyId" className="field-input" defaultValue="">
                    <option value="">— Aucune / nouvelle entreprise —</option>
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}{c.siren ? ` (${c.siren})` : ''}</option>
                    ))}
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="field-label">Ou nouvelle entreprise</span>
                    <input name="companyName" defaultValue={lead?.companyName ?? ''} className="field-input" />
                  </label>
                  <label className="block">
                    <span className="field-label">SIREN</span>
                    <input name="siren" inputMode="numeric" defaultValue={lead?.siren ?? ''} className="field-input" />
                  </label>
                </div>
                <label className="block">
                  <span className="field-label">Qualité dans l’entreprise</span>
                  <input name="role" className="field-input" />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="sendActivation" defaultChecked /> Envoyer le lien d’activation
                </label>
                <p className="text-xs text-muted">Sans envoi d’e-mail configuré, générez le lien d’activation depuis la fiche du client pour le lui transmettre.</p>
              </div>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
