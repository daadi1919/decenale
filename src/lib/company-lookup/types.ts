export interface CompanyInfo {
  siren: string;
  siret?: string;
  name: string;
  legalForm: string;
  address: string;
  postalCode: string;
  city: string;
  creationDate: string;
  nafCode: string;
  active: boolean;
  directorFirstName: string;
  directorLastName: string;
}

/**
 * Fournisseur d'informations d'entreprise. Implémentation actuelle : API publique
 * « Recherche d'entreprises » (data.gouv). Une autre source autorisée (API SIRENE de
 * l'INSEE avec clé, fournisseur commercial) peut être ajoutée en implémentant cette interface.
 */
export interface CompanyLookupProvider {
  id: string;
  lookup(sirenOrSiret: string): Promise<CompanyInfo | null>;
}
