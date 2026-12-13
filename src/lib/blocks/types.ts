export const BLOCK_TYPES = [
  'hero',
  'highlights',
  'trades_grid',
  'features',
  'steps',
  'checklist',
  'faq',
  'cta',
  'rich_text',
  'image_text',
  'products_grid',
  'testimonials',
  'articles_list',
  'quote_form',
  'contact_info',
  'legal_info',
] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

export interface Section {
  id: string;
  type: BlockType;
  hidden?: boolean;
  data: Record<string, unknown>;
}
