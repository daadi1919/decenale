import Link from 'next/link';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { settings } from '@/lib/db/schema';
import { requireUser } from '@/lib/auth/session';
import { parseSettings, SETTINGS_GROUPS, SETTINGS_KEYS, type SettingsKey } from '@/lib/settings/definitions';
import { saveSettingsAction } from '@/lib/admin/site-actions';
import { ActionForm } from '@/components/admin/ActionForm';
import { JsonField } from '@/components/admin/SchemaEditor';
import { PageHeader } from '@/components/admin/ui';

export default async function SettingsPage(props: PageProps<'/admin/parametres'>) {
  await requireUser('settings:write');
  const g = (await props.searchParams).groupe;
  const key: SettingsKey = SETTINGS_KEYS.includes(g as SettingsKey) ? (g as SettingsKey) : 'site';
  const [row] = await db.select().from(settings).where(eq(settings.key, key));
  const value = parseSettings(key, row?.value);
  const group = SETTINGS_GROUPS[key];
  return (
    <>
      <PageHeader title="Paramètres" description="Informations générales, légales et techniques du site." />
      <nav aria-label="Groupes de paramètres" className="mb-5 flex flex-wrap gap-2">
        {SETTINGS_KEYS.map((k) => (
          <Link
            key={k}
            href={`/admin/parametres?groupe=${k}`}
            aria-current={k === key ? 'page' : undefined}
            className="rounded-full border border-line bg-white px-3.5 py-1.5 text-sm font-bold text-navy hover:border-brand aria-[current=page]:border-navy aria-[current=page]:bg-navy aria-[current=page]:text-white"
          >
            {SETTINGS_GROUPS[k].label}
          </Link>
        ))}
      </nav>
      <div className="rounded-2xl border border-line bg-white p-5 sm:p-6">
        <h2 className="text-xl font-black">{group.label}</h2>
        <p className="mb-5 text-sm text-muted">{group.description}</p>
        <ActionForm key={key} action={saveSettingsAction.bind(null, key)}>
          <JsonField name="payload" fields={group.fields} initial={value as Record<string, unknown>} />
        </ActionForm>
      </div>
    </>
  );
}
