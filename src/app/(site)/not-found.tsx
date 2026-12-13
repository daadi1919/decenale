import Link from 'next/link';
import { MascotBody } from '@/components/site/Mascot';

export default function NotFound() {
  return (
    <div className="container-site flex flex-col items-center py-16 text-center">
      <MascotBody width={150} />
      <h1 className="mt-4 text-3xl font-black">Page introuvable</h1>
      <p className="mt-2 text-muted">Cette page n’existe pas ou a été déplacée.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link href="/" className="btn-secondary">Accueil</Link>
        <Link href="/devis" className="btn">Demander un devis</Link>
      </div>
    </div>
  );
}
