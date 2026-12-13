import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth/session';
import { LoginForm } from './LoginForm';
import { MascotFace } from '@/components/site/Mascot';

export const metadata: Metadata = { title: 'Connexion – Administration', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  if (await getCurrentUser()) redirect('/admin');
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
        <LoginForm />
      </div>
    </main>
  );
}
