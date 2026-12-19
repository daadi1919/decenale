import { requireMail } from '@/lib/emailing/server';
import { uploadImportAction } from '@/lib/emailing/actions/imports';
import { ActionForm } from '@/components/admin/ActionForm';
import { Card, PageHeader } from '@/components/admin/ui';

export default async function NewImportPage() {
  await requireMail('mail:contacts');
  return (
    <>
      <PageHeader title="Nouvelle importation" description="Étape 1 sur 10 — choix du fichier." back={{ href: '/admin/emailing/importations', label: 'Importations' }} />
      <Card>
        <ActionForm action={uploadImportAction} submitLabel="Analyser le fichier" className="grid gap-4">
          <label className="field-label">
            Fichier CSV, XLS ou XLSX (3,5 Mo au maximum)
            <input type="file" name="file" required accept=".csv,.txt,.tsv,.xls,.xlsx,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="field-input" />
          </label>
          <ul className="list-disc pl-5 text-sm text-muted">
            <li>Encodage (UTF-8, UTF-16, Windows-1252) et séparateur (virgule, point-virgule, tabulation…) détectés automatiquement.</li>
            <li>Classeurs à plusieurs feuilles : vous choisirez la feuille à l’étape suivante.</li>
            <li>Les colonnes peuvent porter n’importe quel nom et être dans n’importe quel ordre : la correspondance est proposée puis modifiable.</li>
            <li>Rien n’est enregistré dans les contacts avant la validation finale.</li>
          </ul>
        </ActionForm>
      </Card>
    </>
  );
}
