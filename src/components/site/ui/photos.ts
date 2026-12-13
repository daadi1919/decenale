/**
 * Photographies par défaut du front-office.
 *
 * Elles ne s'affichent que si aucune image n'est renseignée dans l'administration
 * (bandeau, offre, métier) : une image administrée est toujours prioritaire.
 * Provenance : Wikimedia Commons. Les licences CC BY / CC BY-SA imposent de créditer
 * l'auteur, ce que fait le composant <Photo>. Détail dans public/images/site/CREDITS.md.
 */
export interface StockPhoto {
  src: string;
  width: number;
  height: number;
  alt: string;
  author: string;
  license: string;
  source: string;
}

export const PHOTOS = {
  chantierMaison: {
    src: '/images/site/chantier-maison.jpg',
    width: 2000,
    height: 1307,
    alt: 'Maison individuelle en construction, murs en briques et toiture en ardoise posée',
    author: 'Lionel Allorge',
    license: 'CC BY-SA 3.0',
    source: 'https://commons.wikimedia.org/wiki/File:Maison_en_construction_%C3%A0_Guignecourt_le_11_juillet_2015.jpg',
  },
  ossatureBois: {
    src: '/images/site/ossature-bois.jpg',
    width: 2000,
    height: 1333,
    alt: 'Maison à ossature bois en cours de construction',
    author: 'Lionel Allorge',
    license: 'CC BY-SA 3.0',
    source: 'https://commons.wikimedia.org/wiki/File:Maison_en_construction_%C3%A0_Chevreuse_le_24_ao%C3%BBt_2014_-_2.jpg',
  },
  electricien: {
    src: '/images/site/electricien.jpg',
    width: 2000,
    height: 1333,
    alt: 'Électricien sur une nacelle intervenant sur une installation',
    author: 'Garry Knight',
    license: 'CC BY 2.0',
    source: 'https://commons.wikimedia.org/wiki/File:Electrician_-_Flickr_-_garryknight.jpg',
  },
  carrelage: {
    src: '/images/site/carrelage.jpg',
    width: 2000,
    height: 1335,
    alt: 'Pose de carrelage grand format avec un système de nivellement',
    author: 'Frank Winkelmann',
    license: 'CC0',
    source: 'https://commons.wikimedia.org/wiki/File:Verlegen_von_Fliesen_mit_einem_Nivelliersystem.jpg',
  },
} satisfies Record<string, StockPhoto>;

/** Photo par défaut d'une offre, d'après son adresse. */
export function productPhoto(slug: string): StockPhoto {
  if (/rc|responsabilit/i.test(slug)) return PHOTOS.electricien;
  return PHOTOS.ossatureBois;
}

/** Photo par défaut d'un métier, d'après son adresse (repli : chantier de maison). */
export function tradePhoto(slug: string): StockPhoto {
  if (/electr/i.test(slug)) return PHOTOS.electricien;
  if (/carrel|sol|chape/i.test(slug)) return PHOTOS.carrelage;
  if (/charpent|menuis|ossature|bois/i.test(slug)) return PHOTOS.ossatureBois;
  return PHOTOS.chantierMaison;
}
