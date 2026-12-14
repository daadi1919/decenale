/**
 * Paramètres de la veille, stockés dans la table `settings` existante (clé « veille »).
 * Les valeurs techniques ont des bornes de sécurité ; aucune valeur métier n'est imposée.
 */
import { z } from 'zod';
import { VEILLE_PERMISSION_VALUES } from './permissions';

const perms = z.array(z.enum(VEILLE_PERMISSION_VALUES)).catch([]);

const technicalDefaults = { sliceSeconds: 240, pageSize: 100, jobMaxAttempts: 3, websiteMaxPages: 5, userAgentContact: '' };

export const veilleSettingsSchema = z.object({
  rolePermissions: z.object({ editor: perms.default([]), sales: perms.default([]) }).catch({ editor: [], sales: [] }),
  technical: z
    .object({
      /** Durée maximale d'une tranche de traitement (secondes), sous la limite de la plateforme (300 s sur Hobby). */
      sliceSeconds: z.coerce.number().int().min(20).max(780).catch(technicalDefaults.sliceSeconds),
      /** Taille de page demandée aux sources (bornée ensuite par la limite propre à chaque API). */
      pageSize: z.coerce.number().int().min(1).max(1000).catch(technicalDefaults.pageSize),
      /** Nouvelles tentatives d'une tâche en échec technique (erreur réseau, quota). */
      jobMaxAttempts: z.coerce.number().int().min(1).max(20).catch(technicalDefaults.jobMaxAttempts),
      /** Pages analysées au maximum par site lors de l'enrichissement. */
      websiteMaxPages: z.coerce.number().int().min(1).max(15).catch(technicalDefaults.websiteMaxPages),
      /** Contact ajouté à l'en-tête User-Agent (recommandé par les API publiques). */
      userAgentContact: z.string().trim().max(200).catch(''),
    })
    .catch(technicalDefaults),
  compliance: z
    .object({
      /**
       * Reprise de l'identité des dirigeants (personnes physiques) dans les prospects transférés
       * et dans les exports. Désactivée tant que l'utilisateur ne l'active pas : voir la licence
       * INPI (art. R. 123-320 du code de commerce) dans la documentation.
       */
      officersInTransfers: z.boolean().catch(false),
      officersInExports: z.boolean().catch(false),
    })
    .catch({ officersInTransfers: false, officersInExports: false }),
});

export type VeilleSettings = z.infer<typeof veilleSettingsSchema>;

export function parseVeilleSettings(value: unknown): VeilleSettings {
  return veilleSettingsSchema.parse(value ?? {});
}

export const VEILLE_SETTINGS_KEY = 'veille';
