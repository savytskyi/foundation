import { readFileSync } from 'node:fs';

const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const isFixedOffer = ({ planId, productId, variablePrice, fixedPrice }) =>
  Boolean(fixedPrice || ((planId || productId) && variablePrice !== true));

export function checkPricing(content, locale, catalog, { production = false } = {}) {
  const needsFixedCatalog = content.plans.some(isFixedOffer);
  if (!catalog && needsFixedCatalog && production) {
    return ['Set LANDING_CATALOG_FILE to the intended release catalog snapshot before building fixed-price offers.'];
  }
  if (!catalog && !needsFixedCatalog) return [];

  const available = catalog ?? read(new URL('../../api/src/scripts/demo-catalog.json', import.meta.url));
  const problems = [];
  for (const offer of content.plans) {
    const { fixedPrice, planId, productId } = offer;
    const id = planId ?? productId;
    const fixed = isFixedOffer(offer);
    if (!fixed && (!catalog || !id)) continue;

    const matches = (planId ? available.plans : available.products).filter((entry) => entry.id === id);
    const [entry] = matches;
    if (!id || matches.length !== 1) {
      problems.push(`${offer.name}: ${fixed ? 'fixed price and offering ID' : 'offering ID'} must match exactly one release catalog entry.`);
      continue;
    }
    if (!fixed) continue;

    const interval = planId ? entry.interval : 'ONE_TIME';
    if (!fixedPrice || fixedPrice.amountMinor !== entry.priceCents
      || fixedPrice.currency !== entry.currency || fixedPrice.interval !== interval) {
      problems.push(`${offer.name}: fixed price and offering ID must match exactly one release catalog entry.`);
      continue;
    }
    const format = new Intl.NumberFormat(locale, { style: 'currency', currency: entry.currency });
    const digits = format.resolvedOptions().maximumFractionDigits;
    const rendered = format.format(entry.priceCents / 10 ** digits);
    const intervalLabel = content.intervalLabels?.[interval];
    if (offer.price !== rendered || !intervalLabel || offer.priceNote !== intervalLabel) {
      problems.push(`${offer.name}: display ${rendered} and the localized label for ${interval} from intervalLabels.`);
    }
  }
  return problems;
}

if (import.meta.main) {
  const content = read(new URL('../src/content/pricing.json', import.meta.url));
  const { locale } = read(new URL('../src/content/site.json', import.meta.url));
  const snapshot = process.env.LANDING_CATALOG_FILE?.trim();
  const production = process.argv.includes('--production') || process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
  const problems = checkPricing(content, locale, snapshot ? read(snapshot) : null, { production });
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('Landing pricing checks passed.');
  }
}
