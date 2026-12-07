import * as crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import type { PricingChangeItem, PricingDiff, PricingSnapshot, PricingTier } from './types.js';

const KNOWN_TIER_NAMES = [
  'free',
  'hobby',
  'personal',
  'starter',
  'basic',
  'essential',
  'essentials',
  'standard',
  'plus',
  'pro',
  'professional',
  'core',
  'team',
  'teams',
  'growth',
  'business',
  'company',
  'organization',
  'scale',
  'premium',
  'advanced',
  'unlimited',
  'enterprise',
  'custom',
  'pay as you go',
  'pay-as-you-go',
];

const TIER_NAME_RE = new RegExp(
  `^(${KNOWN_TIER_NAMES.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(\\s+(plan|tier))?$`,
  'i',
);

const CURRENCY_SYMBOLS: Record<string, string> = {
  $: 'USD',
  '€': 'EUR',
  '£': 'GBP',
  '¥': 'JPY',
  '₩': 'KRW',
};

const PRICE_PATTERN = /(?:US)?([$€£¥₩])\s?(\d{1,4}(?:,\d{3})*(?:\.\d{1,2})?)\s*(?:\/\s*(?:user|seat|member|editor|month|mo|year|yr)s?(?:\s*\/\s*(?:month|mo|year|yr))?|\s*per\s+(?:user|seat|member|month|year)(?:\s*\/\s*(?:month|mo|year|yr))?)?/gi;

function parseNumber(raw: string): number | null {
  const num = Number(raw.replace(/,/g, ''));
  return Number.isFinite(num) ? num : null;
}

function detectUnit(context: string): string {
  const lower = context.toLowerCase();
  const hasPerMonth = /\/\s*(mo|month)\b|per\s+month|\bmonthly\b/.test(lower);
  const hasPerYear = /\/\s*(year|yr)\b|per\s+year/.test(lower);
  if (/per\s+(user|seat|member|editor)|\/\s*(user|seat|member|editor)/.test(lower)) {
    return hasPerYear && !hasPerMonth ? '/user/year' : '/user/month';
  }
  if (hasPerMonth) {
    return '/month';
  }
  if (hasPerYear) {
    return '/year';
  }
  return '/month';
}

function extractPriceFromBlock(blockText: string): {
  priceMonthly: number | null;
  priceAnnual: number | null;
  currency: string;
  unit: string;
  rawPriceText: string;
  isCustomContact: boolean;
  isFree: boolean;
} {
  const compact = blockText.replace(/\s+/g, ' ').trim();
  const isCustom = /\b(contact\s*(sales|us)|custom\s*pricing|talk\s*to\s*sales|request\s*(a\s*)?demo|get\s*a\s*quote|let['’]?s\s*talk)\b/i.test(
    compact,
  );

  const matches: Array<{ symbol: string; value: number; raw: string; index: number }> = [];
  PRICE_PATTERN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = PRICE_PATTERN.exec(compact)) !== null) {
    const val = parseNumber(m[2] ?? '');
    if (val !== null && val <= 50_000) {
      matches.push({
        symbol: m[1] ?? '$',
        value: val,
        raw: m[0].trim(),
        index: m.index,
      });
    }
  }

  if (matches.length > 0) {
    // Prefer subscription-scale prices (>= 1 or exact 0) over micro usage-unit numbers like $0.05/req
    const first = matches.find((item) => item.value === 0 || item.value >= 1) ?? matches[0];
    const currency = CURRENCY_SYMBOLS[first.symbol] ?? 'USD';
    const nearby = compact.slice(Math.max(0, first.index - 15), first.index + first.raw.length + 35);
    const unit = detectUnit(nearby);
    const isFree = first.value === 0;

    let priceMonthly: number | null = first.value;
    let priceAnnual: number | null = null;
    if (unit === '/year') {
      priceAnnual = first.value;
      priceMonthly = Number((first.value / 12).toFixed(2));
    }

    // If a second distinct price appears nearby (e.g. annual vs monthly toggle text), capture it
    if (matches.length >= 2) {
      const second = matches[1];
      if (second.value > 0 && second.value !== first.value && second.value < first.value * 15) {
        if (second.value > first.value * 6) {
          priceAnnual = second.value;
        }
      }
    }

    return {
      priceMonthly,
      priceAnnual,
      currency,
      unit,
      rawPriceText: first.raw,
      isCustomContact: isCustom && first.value === 0,
      isFree,
    };
  }

  if (isCustom) {
    return {
      priceMonthly: null,
      priceAnnual: null,
      currency: 'USD',
      unit: 'custom',
      rawPriceText: 'Custom / Contact Sales',
      isCustomContact: true,
      isFree: false,
    };
  }

  if (/\bfree\b|\$0\b/i.test(compact)) {
    return {
      priceMonthly: 0,
      priceAnnual: 0,
      currency: 'USD',
      unit: '/month',
      rawPriceText: '$0 / Free',
      isCustomContact: false,
      isFree: true,
    };
  }

  return {
    priceMonthly: null,
    priceAnnual: null,
    currency: 'USD',
    unit: 'unknown',
    rawPriceText: '',
    isCustomContact: false,
    isFree: false,
  };
}

function normalizeForHash(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b20\d{2}\b/g, '') // ignore copyright years
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractPricingSnapshot(html: string, pricingUrl?: string): PricingSnapshot {
  const capturedAt = new Date().toISOString();
  if (!html || !html.trim()) {
    return {
      pricingUrl,
      detected: false,
      currencies: [],
      hasFreePlan: false,
      hasFreeTrial: false,
      hasEnterpriseCustom: false,
      hasUsageBased: false,
      hasAnnualDiscount: false,
      lowestPaidMonthlyPrice: null,
      highestPaidMonthlyPrice: null,
      tiers: [],
      contentHash: '',
      capturedAt,
      excerpt: '',
    };
  }

  const $ = cheerio.load(html);
  $('script, style, noscript, svg, template, iframe').remove();
  // Remove footer/nav boilerplate when computing main pricing text if <main> exists
  const mainRoot = $('main').length > 0 ? $('main').first() : $('body');
  const fullText = mainRoot.text().replace(/\s+/g, ' ').trim();

  const currencies = new Set<string>();
  const currencyMatches = fullText.match(/[$€£¥₩]/g) ?? [];
  for (const sym of currencyMatches) {
    if (CURRENCY_SYMBOLS[sym]) currencies.add(CURRENCY_SYMBOLS[sym]);
  }
  if (/\bUSD\b/.test(fullText)) currencies.add('USD');
  if (/\bEUR\b/.test(fullText)) currencies.add('EUR');
  if (/\bGBP\b/.test(fullText)) currencies.add('GBP');

  const tierMap = new Map<string, PricingTier>();

  // Scan headings and compact leaf labels that match canonical SaaS pricing tier names
  mainRoot.find('h1, h2, h3, h4, th, p, span, strong, [class*="tier"], [class*="plan"]').each((_, el) => {
    const tag = $(el).prop('tagName')?.toLowerCase() ?? '';
    // For non-heading elements (p/span/strong), require leaf-like nodes to avoid matching nav/buttons
    if ((tag === 'p' || tag === 'span' || tag === 'strong') && ($(el).children().length > 1 || $(el).closest('nav, footer, button, a').length > 0)) {
      return;
    }
    const headingText = $(el).text().replace(/\s+/g, ' ').trim();
    if (!headingText || headingText.length > 32) return;
    if (!TIER_NAME_RE.test(headingText)) return;

    const normalizedName = headingText
      .replace(/\s+(plan|tier)$/i, '')
      .trim();
    const key = normalizedName.toLowerCase();

    // Climb up 1-3 ancestor containers to find the pricing card enclosing this heading,
    // without crossing into a parent container that holds multiple pricing tiers.
    let card = $(el).parent();
    for (let depth = 0; depth < 3; depth++) {
      const txt = card.text().replace(/\s+/g, ' ').trim();
      const hasPriceOrCustom =
        PRICE_PATTERN.test(txt) ||
        /\b(contact\s*sales|custom|free\s+forever|\$0|per\s+month|\/\s*mo)\b/i.test(txt);
      PRICE_PATTERN.lastIndex = 0;
      if (hasPriceOrCustom && txt.length >= 6 && txt.length <= 2500) {
        break;
      }
      const nextParent = card.parent();
      const nextTag = nextParent.prop('tagName')?.toLowerCase();
      if (nextParent.length === 0 || nextTag === 'body' || nextTag === 'main') {
        break;
      }
      // Do not climb into a grid wrapper containing multiple tier headings
      let siblingTierCount = 0;
      nextParent.find('h1, h2, h3, h4, th').each((__, h) => {
        const t = $(h).text().replace(/\s+/g, ' ').trim();
        if (t.length <= 32 && TIER_NAME_RE.test(t)) siblingTierCount++;
      });
      if (siblingTierCount > 1) {
        break;
      }
      card = nextParent;
    }

    const cardText = card.text().replace(/\s+/g, ' ').trim();
    if (cardText.length > 3500) return; // Avoid swallowing the entire page

    const extracted = extractPriceFromBlock(cardText);
    // Skip add-on rows like "Custom Domain $0.125/hr" or headings with zero price/custom signal on non-heading tags
    if (key === 'custom' && extracted.priceMonthly !== null && extracted.priceMonthly < 1) {
      return;
    }
    if ((tag === 'p' || tag === 'span' || tag === 'strong') && extracted.priceMonthly === null && !extracted.isCustomContact && !extracted.isFree) {
      return;
    }

    const highlights: string[] = [];
    card.find('li').each((__, li) => {
      const itemText = $(li).text().replace(/\s+/g, ' ').trim();
      if (itemText.length >= 4 && itemText.length <= 140 && highlights.length < 6) {
        highlights.push(itemText);
      }
    });

    const isNamedCustom = (key === 'enterprise' || key === 'custom') && extracted.priceMonthly === null;
    const candidate: PricingTier = {
      name: normalizedName.charAt(0).toUpperCase() + normalizedName.slice(1),
      priceMonthly: extracted.priceMonthly,
      priceAnnual: extracted.priceAnnual,
      currency: extracted.currency,
      unit: isNamedCustom ? 'custom' : extracted.unit,
      rawPriceText: extracted.rawPriceText || (isNamedCustom ? 'Custom / Enterprise' : ''),
      isCustomContact: extracted.isCustomContact || isNamedCustom,
      isFree: extracted.isFree || key === 'free' || key === 'hobby',
      highlights,
    };

    const existing = tierMap.get(key);
    const candidateScore =
      (candidate.priceMonthly !== null ? 3 : 0) +
      (candidate.isCustomContact ? 2 : 0) +
      candidate.highlights.length;
    const existingScore = existing
      ? (existing.priceMonthly !== null ? 3 : 0) +
        (existing.isCustomContact ? 2 : 0) +
        existing.highlights.length
      : -1;

    if (!existing || candidateScore > existingScore) {
      tierMap.set(key, candidate);
    }
  });

  const tiers = Array.from(tierMap.values());

  const paidPrices = tiers
    .map((t) => t.priceMonthly)
    .filter((p): p is number => p !== null && p >= 1);

  // Fallback page-level price scan if no explicit paid tier cards matched
  // (ignores micro usage-based unit fees < $1 such as $0.01/GB)
  if (paidPrices.length === 0) {
    PRICE_PATTERN.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = PRICE_PATTERN.exec(fullText)) !== null) {
      const val = parseNumber(m[2] ?? '');
      if (val !== null && val >= 1 && val <= 10_000) {
        paidPrices.push(val);
      }
    }
  }

  const hasFreePlan =
    tiers.some((t) => t.isFree) ||
    /\b(free\s+(plan|forever|tier)|start\s+for\s+free|\$0\s*\/\s*mo)/i.test(fullText);
  const hasFreeTrial = /\b(\d+[-\s]?day\s+free\s+trial|free\s+trial|try\s+(it\s+)?free)\b/i.test(fullText);
  const hasEnterpriseCustom =
    tiers.some((t) => t.isCustomContact) ||
    /\b(enterprise|contact\s+sales|custom\s+pricing)\b/i.test(fullText);
  const hasUsageBased = /\b(pay[-\s]as[-\s]you[-\s]go|usage[-\s]based|per\s+(1,000|1k|million|api\s+call|credit|token|event))\b/i.test(
    fullText,
  );
  const hasAnnualDiscount = /\b(save\s+\d+%|billed\s+annually|annual\s+discount|2\s+months?\s+free)\b/i.test(fullText);

  const detected = tiers.length > 0 || paidPrices.length > 0 || hasFreePlan || hasEnterpriseCustom;

  const lowestPaidMonthlyPrice = paidPrices.length > 0 ? Math.min(...paidPrices) : null;
  const highestPaidMonthlyPrice = paidPrices.length > 0 ? Math.max(...paidPrices) : null;

  const hashPayload = JSON.stringify({
    tiers: tiers.map((t) => ({
      n: t.name.toLowerCase(),
      m: t.priceMonthly,
      a: t.priceAnnual,
      c: t.isCustomContact,
      f: t.isFree,
    })),
    flags: [hasFreePlan, hasFreeTrial, hasEnterpriseCustom, hasUsageBased, hasAnnualDiscount],
    excerpt: normalizeForHash(fullText.slice(0, 2000)),
  });

  const contentHash = crypto.createHash('sha256').update(hashPayload).digest('hex').slice(0, 16);

  return {
    pricingUrl,
    detected,
    currencies: currencies.size > 0 ? Array.from(currencies) : detected ? ['USD'] : [],
    hasFreePlan,
    hasFreeTrial,
    hasEnterpriseCustom,
    hasUsageBased,
    hasAnnualDiscount,
    lowestPaidMonthlyPrice,
    highestPaidMonthlyPrice,
    tiers,
    contentHash,
    capturedAt,
    excerpt: fullText.slice(0, 400),
  };
}

/**
 * Compares a previously saved PricingSnapshot against a newly captured snapshot
 * to emit structured, actionable competitor pricing alerts.
 */
export function diffPricingSnapshots(
  domain: string,
  previous: PricingSnapshot | null | undefined,
  current: PricingSnapshot,
): PricingDiff {
  if (!previous) {
    return {
      domain,
      hasBaseline: false,
      hasChanges: false,
      severity: 'none',
      changes: [],
      summary: `Baseline snapshot recorded for ${domain} (${current.tiers.length} tiers detected).`,
      currentCapturedAt: current.capturedAt,
    };
  }

  const changes: PricingChangeItem[] = [];
  const prevMap = new Map(previous.tiers.map((t) => [t.name.toLowerCase(), t]));
  const currMap = new Map(current.tiers.map((t) => [t.name.toLowerCase(), t]));

  // 1. Added tiers & price changes
  for (const [key, currTier] of currMap.entries()) {
    const prevTier = prevMap.get(key);
    if (!prevTier) {
      changes.push({
        type: 'tier_added',
        tierName: currTier.name,
        currentValue: currTier.priceMonthly ?? currTier.rawPriceText,
        description: `New tier added: ${currTier.name} (${currTier.rawPriceText || 'pricing listed'})`,
      });
      continue;
    }

    if (
      prevTier.priceMonthly !== null &&
      currTier.priceMonthly !== null &&
      prevTier.priceMonthly !== currTier.priceMonthly
    ) {
      const isIncrease = currTier.priceMonthly > prevTier.priceMonthly;
      const deltaPercent =
        prevTier.priceMonthly > 0
          ? Number((((currTier.priceMonthly - prevTier.priceMonthly) / prevTier.priceMonthly) * 100).toFixed(1))
          : null;
      changes.push({
        type: isIncrease ? 'price_increase' : 'price_decrease',
        tierName: currTier.name,
        field: 'priceMonthly',
        previousValue: prevTier.priceMonthly,
        currentValue: currTier.priceMonthly,
        deltaPercent,
        description: `${currTier.name} monthly price ${isIncrease ? 'increased' : 'decreased'} from ${prevTier.currency} ${prevTier.priceMonthly} to ${currTier.currency} ${currTier.priceMonthly}${deltaPercent !== null ? ` (${deltaPercent > 0 ? '+' : ''}${deltaPercent}%)` : ''}`,
      });
    }
  }

  // 2. Removed tiers
  for (const [key, prevTier] of prevMap.entries()) {
    if (!currMap.has(key)) {
      changes.push({
        type: 'tier_removed',
        tierName: prevTier.name,
        previousValue: prevTier.priceMonthly ?? prevTier.rawPriceText,
        description: `Tier removed: ${prevTier.name}`,
      });
    }
  }

  // 3. Pricing model flag changes
  const modelChecks: Array<{ key: keyof PricingSnapshot; label: string }> = [
    { key: 'hasFreePlan', label: 'Free plan availability' },
    { key: 'hasFreeTrial', label: 'Free trial availability' },
    { key: 'hasEnterpriseCustom', label: 'Enterprise custom tier' },
    { key: 'hasUsageBased', label: 'Usage-based pricing' },
  ];
  for (const check of modelChecks) {
    if (previous[check.key] !== current[check.key]) {
      changes.push({
        type: 'model_changed',
        field: check.key,
        previousValue: Boolean(previous[check.key]),
        currentValue: Boolean(current[check.key]),
        description: `${check.label} changed from ${previous[check.key] ? 'Yes' : 'No'} to ${current[check.key] ? 'Yes' : 'No'}`,
      });
    }
  }

  // 4. Fallback copy change if hash differs without structural diff
  if (changes.length === 0 && previous.contentHash && current.contentHash && previous.contentHash !== current.contentHash) {
    changes.push({
      type: 'copy_changed',
      field: 'contentHash',
      previousValue: previous.contentHash,
      currentValue: current.contentHash,
      description: `Pricing page copy/packaging changed (hash ${previous.contentHash} -> ${current.contentHash})`,
    });
  }

  let severity: PricingDiff['severity'] = 'none';
  if (changes.some((c) => c.type === 'price_increase' || c.type === 'price_decrease' || c.type === 'tier_removed')) {
    severity = 'high';
  } else if (changes.some((c) => c.type === 'tier_added' || c.type === 'model_changed')) {
    severity = 'medium';
  } else if (changes.length > 0) {
    severity = 'low';
  }

  const summary =
    changes.length === 0
      ? `No pricing changes detected for ${domain}.`
      : `${domain}: ${changes.length} pricing change(s) detected — ${changes.map((c) => c.description).join('; ')}`;

  return {
    domain,
    hasBaseline: true,
    hasChanges: changes.length > 0,
    severity,
    changes,
    summary,
    previousCapturedAt: previous.capturedAt,
    currentCapturedAt: current.capturedAt,
  };
}
