import 'server-only';
import { revalidatePath, updateTag } from 'next/cache';

export const CONTENT_TAG = 'content';

/** À appeler après toute modification de contenu depuis le back-office (Server Action). */
export function invalidateContent() {
  updateTag(CONTENT_TAG);
  revalidatePath('/', 'layout');
}
