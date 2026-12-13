import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { navMenus } from '@/lib/db/schema';
import { requireUser } from '@/lib/auth/session';
import { saveMenuAction } from '@/lib/admin/site-actions';
import type { EditorField } from '@/lib/admin/editor-types';
import { ActionForm } from '@/components/admin/ActionForm';
import { JsonField } from '@/components/admin/SchemaEditor';
import { Card, PageHeader } from '@/components/admin/ui';

const link: EditorField[] = [
  { kind: 'text', key: 'label', label: 'Libellé' },
  { kind: 'text', key: 'href', label: 'Lien', help: '/chemin interne ou https://…' },
];
const HEADER: EditorField[] = [{ kind: 'list', key: 'items', label: 'Liens du menu principal', itemLabel: 'Lien', titleKey: 'label', fields: link }];
const FOOTER: EditorField[] = [
  {
    kind: 'list',
    key: 'items',
    label: 'Colonnes du pied de page',
    itemLabel: 'Colonne',
    titleKey: 'label',
    fields: [{ kind: 'text', key: 'label', label: 'Titre de la colonne' }, { kind: 'list', key: 'children', label: 'Liens', itemLabel: 'Lien', titleKey: 'label', fields: link }],
  },
];

async function getMenuRaw(key: string) {
  const [row] = await db.select().from(navMenus).where(eq(navMenus.key, key));
  return JSON.parse(JSON.stringify(row?.items ?? []));
}

export default async function NavigationPage() {
  await requireUser('content:write');
  const [header, footer] = await Promise.all([getMenuRaw('header'), getMenuRaw('footer')]);
  return (
    <>
      <PageHeader title="Menus" description="Navigation principale et pied de page." />
      <div className="grid gap-6">
        <Card title="Menu principal">
          <ActionForm action={saveMenuAction.bind(null, 'header')}>
            <JsonField name="payload" fields={HEADER} initial={{ items: header }} />
          </ActionForm>
        </Card>
        <Card title="Pied de page">
          <ActionForm action={saveMenuAction.bind(null, 'footer')}>
            <JsonField name="payload" fields={FOOTER} initial={{ items: footer }} />
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
