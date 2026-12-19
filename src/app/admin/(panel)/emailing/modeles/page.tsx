import Link from 'next/link';
import { requireMail } from '@/lib/emailing/server';
import { listTemplates } from '@/lib/emailing/queries';
import { templateStatusInfo } from '@/lib/emailing/config';
import { duplicateTemplateAction } from '@/lib/emailing/actions/templates';
import { RunButton } from '@/components/admin/veille/parts';
import { Badge, Empty, PageHeader, Table, td } from '@/components/admin/ui';
import { fmtDate } from '@/components/admin/emailing/ui';

export default async function TemplatesPage() {
  await requireMail('mail:templates');
  const rows = await listTemplates();
  return (
    <>
      <PageHeader title="Modèles d’e-mails" description="Chaque modification du contenu crée une nouvelle version ; une campagne lancée conserve la version utilisée au lancement." actions={<Link href="/admin/emailing/modeles/nouveau" className="btn btn-sm">Nouveau modèle</Link>} />
      {rows.length === 0 ? (
        <Empty>Aucun modèle.</Empty>
      ) : (
        <Table head={['Nom', 'Objet', 'Statut', 'Version', 'Modifié le', '']}>
          {rows.map((t) => {
            const st = templateStatusInfo(t.status);
            return (
              <tr key={t.id} className="hover:bg-mist/60">
                <td className={td}>
                  <Link href={`/admin/emailing/modeles/${t.id}`} className="font-bold text-navy hover:underline">{t.name}</Link>
                  {t.description && <div className="text-xs text-muted">{t.description}</div>}
                </td>
                <td className={`${td} text-sm`}>{t.subject}</td>
                <td className={td}><Badge tone={st.tone}>{st.label}</Badge></td>
                <td className={td}>v{t.currentVersion}</td>
                <td className={`${td} text-xs text-muted`}>{fmtDate(t.updatedAt)}</td>
                <td className={td}><RunButton action={duplicateTemplateAction.bind(null, t.id)}>Dupliquer</RunButton></td>
              </tr>
            );
          })}
        </Table>
      )}
    </>
  );
}
