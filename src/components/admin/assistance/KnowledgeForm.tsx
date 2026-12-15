import { asc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatIntents, partners, type ChatKnowledge } from '@/lib/db/schema';
import { AUDIENCES, KNOWLEDGE_KINDS } from '@/lib/assistance/config';
import { ANSWER_VARIABLES } from '@/lib/assistance/text';
import { saveKnowledgeAction } from '@/lib/assistance/actions';
import { ActionForm } from '@/components/admin/ActionForm';

const field = 'field-input min-h-0 py-2 text-sm';
const label = 'grid gap-1 text-sm font-semibold';
const help = 'text-xs font-normal text-muted';

/** Formulaire complet d'une connaissance (création et modification). */
export async function KnowledgeForm({ k }: { k?: ChatKnowledge | null }) {
  const [intents, partnerRows] = await Promise.all([
    db.select({ id: chatIntents.id, label: chatIntents.label, category: chatIntents.category }).from(chatIntents).where(eq(chatIntents.active, true)).orderBy(asc(chatIntents.category), asc(chatIntents.label)),
    db.select({ id: partners.id, name: partners.name }).from(partners).orderBy(asc(partners.name)),
  ]);
  const lines = (a?: string[]) => (a ?? []).join('\n');
  const links = (a?: { label: string; url: string }[]) => (a ?? []).map((l) => `${l.label} | ${l.url}`).join('\n');
  return (
    <ActionForm action={saveKnowledgeAction.bind(null, k?.id ?? null)} redirectTo={k ? undefined : '/admin/assistance/connaissances'} submitLabel={k ? 'Enregistrer' : 'Créer le brouillon'} className="grid gap-5">
      <section className="grid gap-4 rounded-2xl border border-line bg-white p-5 md:grid-cols-2">
        <label className={`${label} md:col-span-2`}>
          Titre
          <input name="title" required maxLength={200} defaultValue={k?.title} className={field} />
        </label>
        <label className={label}>
          Catégorie
          <input name="category" maxLength={80} defaultValue={k?.category} className={field} placeholder="ex. Sinistres" />
        </label>
        <label className={label}>
          Sous-catégorie
          <input name="subcategory" maxLength={80} defaultValue={k?.subcategory} className={field} />
        </label>
        <label className={label}>
          Intention associée
          <select name="intentId" defaultValue={k?.intentId ?? ''} className={field}>
            <option value="">Aucune</option>
            {intents.map((i) => (
              <option key={i.id} value={i.id}>
                {i.category ? `${i.category} · ` : ''}
                {i.label}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Type d’information
          <select name="kind" defaultValue={k?.kind ?? ''} required className={field}>
            <option value="" disabled>
              — Choisir la sensibilité —
            </option>
            {KNOWLEDGE_KINDS.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label}
                {x.sensitive ? ' (sensible)' : ''}
              </option>
            ))}
          </select>
          <span className={help}>Une information sensible est validée par une autre personne que son auteur (si le réglage est actif) et accompagnée d’un avertissement.</span>
        </label>
        <label className={label}>
          Public
          <select name="audience" defaultValue={k?.audience ?? 'all'} className={field}>
            {AUDIENCES.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Fournisseur concerné
          <select name="partnerId" defaultValue={k?.partnerId ?? ''} className={field}>
            <option value="">Tous</option>
            {partnerRows.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <span className={help}>Si renseigné, la réponse n’est proposée qu’aux clients ayant un contrat chez ce fournisseur.</span>
        </label>
        <label className={label}>
          Type de contrat concerné
          <input name="contractType" maxLength={80} defaultValue={k?.contractType} className={field} placeholder="Vide : tous les contrats" />
        </label>
      </section>

      <section className="grid gap-4 rounded-2xl border border-line bg-white p-5 md:grid-cols-2">
        <label className={label}>
          Questions types (une par ligne)
          <textarea name="questions" required rows={5} defaultValue={lines(k?.questions)} className="field-input text-sm" />
        </label>
        <label className={label}>
          Formulations alternatives (une par ligne)
          <textarea name="variants" rows={5} defaultValue={lines(k?.variants)} className="field-input text-sm" />
          <span className={help}>Variantes, tournures familières, fautes fréquentes.</span>
        </label>
        <label className={label}>
          Mots-clés (un par ligne)
          <textarea name="keywords" rows={3} defaultValue={lines(k?.keywords)} className="field-input text-sm" />
        </label>
        <label className={label}>
          Synonymes propres à cette connaissance (un par ligne)
          <textarea name="synonyms" rows={3} defaultValue={lines(k?.synonyms)} className="field-input text-sm" />
        </label>
      </section>

      <section className="grid gap-4 rounded-2xl border border-line bg-white p-5">
        <label className={label}>
          Réponse
          <textarea name="answer" required rows={7} maxLength={6000} defaultValue={k?.answer} className="field-input text-sm" />
        </label>
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-navy">Variables autorisées</summary>
          <ul className="mt-2 grid gap-0.5 sm:grid-cols-2">
            {ANSWER_VARIABLES.map((v) => (
              <li key={v.key}>
                <code className="rounded bg-mist px-1">{`{{${v.key}}}`}</code> {v.label}
                {v.auth ? ' (client connecté)' : ''}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">Seules les données du client connecté sont utilisées. Pour un visiteur, une réponse qui en dépend l’invite à se connecter.</p>
        </details>
        <label className={label}>
          Réponses alternatives (une par ligne, facultatif)
          <textarea name="altAnswers" rows={3} defaultValue={lines(k?.altAnswers)} className="field-input text-sm" />
        </label>
        <label className={label}>
          Conditions d’utilisation (note interne)
          <textarea name="conditions" rows={2} maxLength={2000} defaultValue={k?.conditions} className="field-input text-sm" />
        </label>
      </section>

      <section className="grid gap-4 rounded-2xl border border-line bg-white p-5 md:grid-cols-3">
        <label className={`${label} md:col-span-3`}>
          Source
          <input name="source" maxLength={300} defaultValue={k?.source} className={field} placeholder="Document, conditions générales, procédure interne…" />
        </label>
        <label className={`${label} md:col-span-3`}>
          Liens utiles (« libellé | adresse », un par ligne)
          <textarea name="links" rows={2} defaultValue={links(k?.links)} className="field-input text-sm" />
        </label>
        <label className={`${label} md:col-span-3`}>
          Documents associés (« libellé | adresse », un par ligne)
          <textarea name="documents" rows={2} defaultValue={links(k?.documents)} className="field-input text-sm" />
        </label>
        <label className={label}>
          Valable à partir du
          <input type="date" name="validFrom" defaultValue={k?.validFrom ?? ''} className={field} />
        </label>
        <label className={label}>
          Valable jusqu’au
          <input type="date" name="validUntil" defaultValue={k?.validUntil ?? ''} className={field} />
        </label>
        <label className={label}>
          À réviser le
          <input type="date" name="reviewAt" defaultValue={k?.reviewAt ?? ''} className={field} />
        </label>
      </section>
    </ActionForm>
  );
}
