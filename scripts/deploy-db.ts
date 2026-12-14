/**
 * Étape base de données du build Vercel (`npm run vercel-build`).
 * - Production : applique les migrations en attente (jamais de suppression) puis le seed,
 *   qui n'insère que ce qui manque et ne modifie aucun contenu existant.
 * - Préversions : aucune écriture de schéma, pour ne pas toucher la base de production,
 *   sauf si PREVIEW_DATABASE_ISOLATED=1 est défini. Cette variable ne doit être posée que sur
 *   l'environnement Preview d'une branche dont DATABASE_URL pointe vers une base distincte
 *   (branche Neon de préproduction, par exemple).
 */
import { execSync } from 'node:child_process';

const env = process.env.VERCEL_ENV;
if (env && env !== 'production') {
  if (process.env.PREVIEW_DATABASE_ISOLATED !== '1') {
    console.log(`ℹ Environnement « ${env} » : migrations et seed non exécutés (base non déclarée isolée).`);
    process.exit(0);
  }
  console.log(`ℹ Environnement « ${env} » : base isolée déclarée, application des migrations.`);
}
execSync('tsx scripts/migrate.ts', { stdio: 'inherit' });
execSync('tsx scripts/seed.ts', { stdio: 'inherit' });
