import { requireUser } from '@/lib/auth/session';
import { ROLE_LABELS } from '@/lib/auth/permissions';
import { PASSWORD_MIN_LENGTH } from '@/lib/auth/password';
import { changeOwnPasswordAction } from '@/lib/admin/user-actions';
import { ActionForm } from '@/components/admin/ActionForm';
import { Card, PageHeader } from '@/components/admin/ui';

const input = 'field-input mt-1 min-h-10 py-2 text-sm';

export default async function AccountPage() {
  const me = await requireUser();
  return (
    <>
      <PageHeader title="Mon compte" description={`${me.email} · ${ROLE_LABELS[me.role]}`} />
      <Card title="Changer mon mot de passe" className="max-w-md">
        <ActionForm action={changeOwnPasswordAction} inlineSubmit resetOnSuccess submitLabel="Modifier" submitClassName="btn btn-sm mt-4">
          <div className="grid gap-3">
            <label className="grid text-sm font-semibold">Mot de passe actuel<input name="current" type="password" autoComplete="current-password" required className={input} /></label>
            <label className="grid text-sm font-semibold">Nouveau ({PASSWORD_MIN_LENGTH} caractères min.)<input name="next" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN_LENGTH} className={input} /></label>
            <label className="grid text-sm font-semibold">Confirmation<input name="confirm" type="password" autoComplete="new-password" required className={input} /></label>
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
