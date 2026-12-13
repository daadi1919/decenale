/**
 * Étape base de données du build Vercel (`npm run vercel-build`).
 * - Production : applique les migrations en attente (jamais de suppression) puis le seed,
 *   qui n'insère que ce qui manque et ne modifie aucun contenu existant.
 * - Préversions : aucune écriture de schéma, pour ne pas toucher la base de production
 *   tant qu'une base de préproduction distincte n'est pas connectée.
 */
import { execSync } from 'node:child_process';

const env = process.env.VERCEL_ENV;
if (env && env !== 'production') {
  console.log(`ℹ Environnement « ${env} » : migrations et seed non exécutés.`);
  process.exit(0);
}
execSync('tsx scripts/migrate.ts', { stdio: 'inherit' });
execSync('tsx scripts/seed.ts', { stdio: 'inherit' });
