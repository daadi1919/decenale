export interface NavItem {
  label: string;
  href: string;
  /** Sous-liens : colonnes du pied de page ou sous-menu. */
  children?: NavItem[];
}
