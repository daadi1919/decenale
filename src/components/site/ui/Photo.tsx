import Image from 'next/image';
import { SafeImage } from '../SafeImage';
import type { StockPhoto } from './photos';

/**
 * Image administrée si elle existe, sinon photographie par défaut créditée.
 * Le crédit est exigé par les licences Creative Commons BY et BY-SA.
 */
export function Photo({
  src,
  alt,
  fallback,
  className = '',
  imgClassName = 'h-full w-full object-cover',
  sizes,
  priority,
  creditLink = true,
}: {
  src?: string | null;
  alt?: string;
  fallback: StockPhoto;
  className?: string;
  imgClassName?: string;
  sizes: string;
  priority?: boolean;
  /** false lorsque la photo est déjà dans un lien (un lien ne peut pas en contenir un autre). */
  creditLink?: boolean;
}) {
  if (src) {
    return (
      <div className={`relative overflow-hidden ${className}`}>
        <SafeImage src={src} alt={alt ?? ''} width={1600} height={1067} className={imgClassName} sizes={sizes} priority={priority} />
      </div>
    );
  }
  return (
    <figure className={`relative overflow-hidden ${className}`}>
      <Image src={fallback.src} alt={fallback.alt} width={fallback.width} height={fallback.height} className={imgClassName} sizes={sizes} priority={priority} />
      {fallback.license !== 'CC0' && (
        <figcaption className="s-credit">
          Photo : {fallback.author},{' '}
          {creditLink ? (
            <a href={fallback.source} rel="noopener noreferrer" target="_blank">
              {fallback.license}
            </a>
          ) : (
            fallback.license
          )}
        </figcaption>
      )}
    </figure>
  );
}
