import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { can, ROLE_LABELS } from '@/lib/auth/permissions';
import { logoutAction } from '@/lib/auth/actions';
import { AdminNav } from '@/components/admin/AdminNav';
import { hasVeille } from '@/lib/veille/server';
import { hasEc } from '@/lib/espace-client/server';
import { hasChat } from '@/lib/assistance/server';
import { hasMail } from '@/lib/emailing/server';
import { assistanceBadges } from '@/lib/assistance/admin-queries';
import { ADMIN_MENU, MENU_COOKIE, menuPermissions, parseOpenCookie, permissionKey, resolveMenu, type MenuPermission } from '@/lib/admin/menu';

export const metadata: Metadata = { title: 'Administration', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  // Droits résolus côté serveur (rôles du back-office, droits propres à la veille et à l'espace client).
  const granted = new Map<string, boolean>();
  for (const p of menuPermissions(ADMIN_MENU)) {
    const key = permissionKey(p);
    if (granted.has(key)) continue;
    granted.set(
      key,
      'core' in p ? can(user.role, p.core) : 'veille' in p ? await hasVeille(user, p.veille) : 'ec' in p ? await hasEc(user, p.ec) : 'chat' in p ? await hasChat(user, p.chat) : await hasMail(user, p.mail),
    );
  }
  const badges = granted.get('chat:chat:read') ? await assistanceBadges(user.id).catch(() => ({})) : {};
  const menu = resolveMenu(ADMIN_MENU, (p: MenuPermission) => granted.get(permissionKey(p)) === true, badges);
  const initialOpen = parseOpenCookie((await cookies()).get(MENU_COOKIE)?.value);
  return (
    <div className="min-h-dvh bg-mist lg:flex">
      <AdminNav menu={menu} initialOpen={initialOpen} user={{ name: user.name, roleLabel: ROLE_LABELS[user.role] }} logout={logoutAction} />
      <div className="min-w-0 flex-1 px-4 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </div>
    </div>
  );
}
