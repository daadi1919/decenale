import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth/session';
import { LoginForm } from './LoginForm';
import { safeAdminNext } from '@/lib/auth/next-path';
import { MascotFace } from '@/components/site/Mascot';

export const metadata: Metadata = { title: 'Connexion – Administration', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: PageProps<'/admin/login'>) {
  const next = safeAdminNext((await searchParams).next);
  if (await getCurrentUser()) redirect(next);
  return (
    <main className="grid min-h-dvh place-items-center bg-mist px-4">
      <div className="w-full max-w-sm rounded-[24px] bg-white p-7 shadow-card">
        <div className="mb-5 flex items-center gap-3">
          <MascotFace size={44} id="mascot-login" />
          <div>
            <h1 className="text-xl font-black">Administration</h1>
            <p className="text-sm text-muted">Accès réservé à l’équipe</p>
          </div>
        </div>
        <LoginForm next={next} />
      </div>
    </main>
  );
}
