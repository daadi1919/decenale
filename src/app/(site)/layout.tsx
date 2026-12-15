import { getMenu, getSettings } from '@/lib/content/queries';
import { organizationJsonLd } from '@/lib/seo/jsonld';
import { Header } from '@/components/site/Header';
import { Footer } from '@/components/site/Footer';
import { MobileCtaBar } from '@/components/site/MobileCtaBar';
import { CallbackDialog } from '@/components/site/CallbackDialog';
import { CookieConsent } from '@/components/site/CookieConsent';
import { JsonLd } from '@/components/site/JsonLd';
import { FormBlock } from '@/components/site/blocks/FormBlock';
import { ChatWidget } from '@/components/assistance/ChatWidget';
import { getChatSettings } from '@/lib/assistance/server';

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [settings, header, footer, chat] = await Promise.all([getSettings(), getMenu('header'), getMenu('footer'), getChatSettings()]);
  const a = settings.analytics;
  return (
    <>
      <Header settings={settings} items={header} />
      <main id="contenu" className="flex-1">
        {children}
      </main>
      <Footer settings={settings} columns={footer} />
      <MobileCtaBar quoteLabel={settings.site.mobileBarQuoteLabel} callbackLabel={settings.site.callbackLabel} />
      {settings.site.callbackLabel && (
        <CallbackDialog>
          <FormBlock formKey="rappel" anchor={false} />
        </CallbackDialog>
      )}
      <CookieConsent provider={a.provider} ga4Id={a.ga4Id} plausibleDomain={a.plausibleDomain} text={a.consentBannerText} />
      {chat.channels.public && <ChatWidget label={chat.appearance.botName === 'Assistant' ? 'Une question ?' : chat.appearance.botName} accent={chat.appearance.accent} position={chat.appearance.position} />}
      <JsonLd data={organizationJsonLd(settings)} />
    </>
  );
}
