/**
 * Descripteurs de champs pour l'éditeur générique du back-office.
 * Un même moteur sert aux blocs de page, aux paramètres, aux menus et aux formulaires.
 */
export type EditorField =
  | { kind: 'text'; key: string; label: string; help?: string; placeholder?: string }
  | { kind: 'textarea'; key: string; label: string; help?: string; rows?: number }
  | { kind: 'markdown'; key: string; label: string; help?: string; rows?: number }
  | { kind: 'url'; key: string; label: string; help?: string; placeholder?: string }
  | { kind: 'image'; key: string; label: string; help?: string }
  | { kind: 'boolean'; key: string; label: string; help?: string }
  | { kind: 'number'; key: string; label: string; help?: string; min?: number; max?: number }
  | { kind: 'select'; key: string; label: string; help?: string; options: { value: string; label: string }[] }
  | { kind: 'strings'; key: string; label: string; help?: string }
  | { kind: 'datetime'; key: string; label: string; help?: string }
  | { kind: 'sections'; key: string; label: string; help?: string }
  | { kind: 'list'; key: string; label: string; help?: string; itemLabel: string; titleKey?: string; fields: EditorField[] };
