import { NextResponse } from 'next/server';
import { getSettings, getTradeCatalog } from '@/lib/content/queries';
import { rechercheEntreprises } from '@/lib/company-lookup/recherche-entreprises';
import { isValidSirenOrSiret, onlyDigits } from '@/lib/forms/siren';
import { rateLimit } from '@/lib/security/rate-limit';
import { getClientIp, hashIp } from '@/lib/security/request';

const provider = rechercheEntreprises;

export async function GET(req: Request) {
  const { quote } = await getSettings();
  if (!quote.companyLookupEnabled) return NextResponse.json({ error: 'Recherche désactivée.' }, { status: 404 });

  const q = onlyDigits(new URL(req.url).searchParams.get('q') ?? '');
  if (!isValidSirenOrSiret(q)) return NextResponse.json({ error: 'Numéro invalide.' }, { status: 400 });

  const ipHash = hashIp(await getClientIp());
  if (!(await rateLimit(`lookup:${ipHash}`, 30, 600))) {
    return NextResponse.json({ error: 'Trop de recherches. Saisissez les informations.' }, { status: 429 });
  }

  try {
    const company = await provider.lookup(q);
    if (!company) return NextResponse.json({ found: false });
    const { trades } = await getTradeCatalog();
    const trade = trades.find((t) => t.nafCodes.includes(company.nafCode))?.name ?? '';
    return NextResponse.json(
      { found: true, company: { ...company, trade } },
      { headers: { 'Cache-Control': 'private, max-age=3600' } },
    );
  } catch (err) {
    console.error('[company-lookup]', provider.id, err);
    return NextResponse.json({ error: 'Recherche indisponible.' }, { status: 503 });
  }
}
