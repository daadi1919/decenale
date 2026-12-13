import Link from 'next/link';
import type { Settings } from '@/lib/settings/definitions';
import { MascotFace } from './Mascot';
import { SafeImage } from './SafeImage';

export function Logo({ settings, idSuffix = 'h' }: { settings: Settings; idSuffix?: string }) {
  const name = settings.site.name || 'Accueil';
  const [first, ...rest] = name.split(' ');
  return (
    <Link href="/" className="flex items-center gap-2.5 font-display text-[1.25rem] font-semibold text-navy sm:text-[1.45rem]" aria-label={`${name}, accueil`}>
      {settings.site.logo ? (
        <SafeImage src={settings.site.logo} alt="" width={46} height={46} className="h-[46px] w-auto" priority />
      ) : settings.site.showMascotLogo ? (
        <MascotFace size={46} id={`mascot-${idSuffix}`} />
      ) : null}
      <span aria-hidden="true">
        {rest.length ? (
          <>
            {first}&nbsp;<b className="font-black text-brand">{rest.join(' ')}</b>
          </>
        ) : (
          <b className="font-black text-brand">{name}</b>
        )}
      </span>
    </Link>
  );
}
