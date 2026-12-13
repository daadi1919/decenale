import { QuoteForm } from '@/components/forms/QuoteForm';
import { Markdown } from '@/components/site/Markdown';
import { getProducts, getPublicForm, getSettings, getTradeCatalog } from '@/lib/content/queries';
import { interpolate } from '@/lib/content/interpolate';

/** Charge la définition du formulaire et les listes de référence, puis rend le composant client. */
export async function FormBlock({ formKey, className, anchor = true }: { formKey: string; className?: string; anchor?: boolean }) {
  const [form, settings, catalog, products] = await Promise.all([getPublicForm(formKey), getSettings(), getTradeCatalog(), getProducts()]);
  if (!form) {
    return <p className="rounded-xl bg-mist p-4 text-muted">Formulaire « {formKey} » indisponible.</p>;
  }
  const vars = settings as unknown as Record<string, Record<string, unknown>>;
  const noticeText = interpolate(interpolate(form.consentText, vars), vars);
  const markdownClass = 'prose prose-sm max-w-none text-muted prose-p:my-1 prose-a:text-brand-dark';
  return (
    <QuoteForm
      form={form}
      trades={catalog.trades.map((t) => t.name)}
      products={products.map((p) => p.name)}
      lookupEnabled={settings.quote.companyLookupEnabled}
      lookupNotice={settings.quote.lookupNotice ? <Markdown className={markdownClass}>{settings.quote.lookupNotice}</Markdown> : undefined}
      notice={noticeText.trim() ? <Markdown className={markdownClass}>{noticeText}</Markdown> : undefined}
      anchorId={anchor && form.type === 'quote' ? 'devis-form' : undefined}
      className={className}
    />
  );
}
