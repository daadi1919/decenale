import Link from 'next/link';

export default function NotFound() {
  return (
    <section className="s-section">
      <div className="s-container">
        <div className="max-w-[40rem]">
          <p className="s-kicker">Erreur 404</p>
          <h1 className="s-h1 mt-2">Page introuvable</h1>
          <p className="s-lead s-muted mt-4">Cette page n’existe pas ou a été déplacée. Vous pouvez repartir de l’accueil ou faire directement votre demande de devis.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/devis" className="s-btn s-btn--primary">Demander un devis</Link>
            <Link href="/" className="s-btn s-btn--ghost">Retour à l’accueil</Link>
          </div>
        </div>
      </div>
    </section>
  );
}
