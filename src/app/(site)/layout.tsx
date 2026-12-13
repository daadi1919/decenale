import { Schibsted_Grotesk } from 'next/font/google';
import { getMenu, getSettings } from '@/lib/content/queries';
import { organizationJsonLd } from '@/lib/seo/jsonld';
import { Header } from '@/components/site/Header';
import { Footer } from '@/components/site/Footer';
import { MobileCtaBar } from '@/components/site/MobileCtaBar';
import { CallbackDialog } from '@/components/site/CallbackDialog';
import { CookieConsent } from '@/components/site/CookieConsent';
import { JsonLd } from '@/components/site/JsonLd';
import { FormBlock } from '@/components/site/blocks/FormBlock';
import './site.css';

// Police du front-office uniquement : le back-office conserve celles du layout racine.
const siteFont = Schibsted_Grotesk({ subsets: ['latin', 'latin-ext'], variable: '--font-site', display: 'swap' });

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [settings, header, footer] = await Promise.all([getSettings(), getMenu('header'), getMenu('footer')]);
  const a = settings.analytics;
  return (
    <div className={`site-root ${siteFont.variable} flex flex-1 flex-col`}>
      <Header settings={settings} items={header} />
      <main id="contenu" className="flex-1">
        {children}
      </main>
      <Footer settings={settings} columns={footer} />
      <MobileCtaBar quoteLabel={settings.site.mobileBarQuoteLabel} callbackLabel={settings.site.callbackLabel} />
      {settings.site.callbackLabel && (
        <CallbackDialog title={settings.site.callbackLabel}>
          <FormBlock formKey="rappel" anchor={false} />
        </CallbackDialog>
      )}
      <CookieConsent provider={a.provider} ga4Id={a.ga4Id} plausibleDomain={a.plausibleDomain} text={a.consentBannerText} />
      <JsonLd data={organizationJsonLd(settings)} />
    </div>
  );
}
