import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md px-6 py-24 text-center">
      <h1 className="text-3xl font-black">Page introuvable</h1>
      <Link href="/" className="btn mt-6">Retour à l’accueil</Link>
    </div>
  );
}
