export interface ActionResult {
  ok: boolean;
  message?: string;
  errors?: string[];
  /** Identifiant créé (redirection côté client après création). */
  id?: string;
}

export const initialResult: ActionResult = { ok: false };
