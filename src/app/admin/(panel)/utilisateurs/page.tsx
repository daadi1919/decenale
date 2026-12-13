import { asc } from 'drizzle-orm';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { requireUser } from '@/lib/auth/session';
import { ROLE_LABELS } from '@/lib/auth/permissions';
import { PASSWORD_MIN_LENGTH } from '@/lib/auth/password';
import { createUserAction, updateUserAction } from '@/lib/admin/user-actions';
import { ActionForm } from '@/components/admin/ActionForm';
import { Card, PageHeader } from '@/components/admin/ui';

const roles = Object.entries(ROLE_LABELS);
const input = 'field-input mt-1 min-h-10 py-2 text-sm';

export default async function UsersPage() {
  const me = await requireUser('users:manage');
  const list = await db.select().from(users).orderBy(asc(users.name));
  return (
    <>
      <PageHeader title="Utilisateurs" description="Administrateur : tout. Rédacteur : contenus et médias. Commercial : demandes de devis." />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid content-start gap-3">
          {list.map((u) => (
            <Card key={u.id} title={<>{u.name} {u.id === me.id && <span className="text-sm font-normal text-muted">(vous)</span>}</>}>
              <p className="-mt-2 mb-3 text-sm text-muted">
                {u.email} · dernière connexion : {u.lastLoginAt ? u.lastLoginAt.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'jamais'}
              </p>
              <ActionForm action={updateUserAction.bind(null, u.id)} inlineSubmit submitLabel="Enregistrer" submitClassName="btn-secondary btn-sm mt-3">
                <div className="grid gap-3 sm:grid-cols-3 sm:items-end">
                  <label className="grid text-sm font-semibold">
                    Rôle
                    <select name="role" defaultValue={u.role} className={input}>{roles.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  </label>
                  <label className="grid text-sm font-semibold">
                    Nouveau mot de passe
                    <input name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} placeholder="Inchangé" className={input} />
                  </label>
                  <label className="flex items-center gap-2 pb-2 text-sm font-semibold">
                    <input type="checkbox" name="active" defaultChecked={u.active} className="size-4 accent-brand" /> Compte actif
                  </label>
                </div>
              </ActionForm>
            </Card>
          ))}
        </div>
        <Card title="Nouveau compte" className="self-start">
          <ActionForm action={createUserAction} inlineSubmit resetOnSuccess submitLabel="Créer le compte" submitClassName="btn btn-sm mt-4 w-full">
            <div className="grid gap-3">
              <label className="grid text-sm font-semibold">Nom<input name="name" required className={input} /></label>
              <label className="grid text-sm font-semibold">E-mail<input name="email" type="email" required className={input} /></label>
              <label className="grid text-sm font-semibold">
                Rôle
                <select name="role" defaultValue="sales" className={input}>{roles.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </label>
              <label className="grid text-sm font-semibold">
                Mot de passe initial ({PASSWORD_MIN_LENGTH} caractères min.)
                <input name="password" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN_LENGTH} className={input} />
              </label>
            </div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
