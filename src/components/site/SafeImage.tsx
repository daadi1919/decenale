import Image from 'next/image';

/** next/image pour les médias Vercel Blob (optimisés), <img> pour les autres URLs. */
export function SafeImage({ src, alt, width, height, className, priority, sizes }: {
  src: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
  priority?: boolean;
  sizes?: string;
}) {
  let optimizable = false;
  try {
    optimizable = new URL(src).hostname.endsWith('.public.blob.vercel-storage.com');
  } catch {
    optimizable = src.startsWith('/');
  }
  if (optimizable) {
    return <Image src={src} alt={alt} width={width} height={height} className={className} priority={priority} sizes={sizes} />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} width={width} height={height} className={className} loading={priority ? 'eager' : 'lazy'} decoding="async" />;
}
