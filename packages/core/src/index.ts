import * as cheerio from 'cheerio';
import {
  discoverKeyPages,
  fetchPage,
  isBlockedHost,
  isPrivateIp,
  normalizeDomain,
  parseAiReadiness,
} from './crawler.js';
import { extractContactSignals } from './contacts.js';
import { detectTechStack, inspectDns } from './techstack.js';
import { extractPricingSnapshot, diffPricingSnapshots } from './pricing.js';
import { generateBattlecard } from './battlecard.js';
import { enrichCompanyWithByokAi } from './byok-ai.js';
import { sendPricingChangeWebhook } from './webhook.js';
import type { AnalyzeOptions, CompanyProfile, FetchedPage } from './types.js';

export * from './types.js';
export {
  normalizeDomain,
  isPrivateIp,
  isBlockedHost,
  discoverKeyPages,
  parseAiReadiness,
  extractContactSignals,
  detectTechStack,
  inspectDns,
  extractPricingSnapshot,
  diffPricingSnapshots,
  generateBattlecard,
  enrichCompanyWithByokAi,
  sendPricingChangeWebhook,
};

function inferCompanyName(domain: string, title: string, ogSiteName?: string): string {
  if (ogSiteName && ogSiteName.trim().length >= 2 && ogSiteName.trim().length <= 45) {
    return ogSiteName.trim();
  }
  if (title) {
    const parts = title.split(/\s+[|\-–—:]\s+/).map((s) => s.trim()).filter(Boolean);
    const shortest = parts.find((p) => p.length >= 2 && p.length <= 30);
    if (shortest) return shortest;
  }
  const stem = domain.split('.')[0] ?? domain;
  return stem.charAt(0).toUpperCase() + stem.slice(1);
}

/**
 * Performs a full lightweight B2B intelligence scan of a single domain:
 * homepage + discovered pricing/about/contact/security pages + robots.txt + llms.txt + security.txt + DNS.
 */
export async function analyzeDomain(rawDomain: string, options: AnalyzeOptions = {}): Promise<CompanyProfile> {
  const startedAt = Date.now();
  const timeoutMs = options.timeoutMs ?? 12_000;
  const includeSubpages = options.includeSubpages ?? true;
  const includeDns = options.includeDns ?? true;

  let normalized: { domain: string; url: string };
  try {
    normalized = normalizeDomain(rawDomain);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      recordType: 'company_profile',
      domain: rawDomain.trim(),
      finalUrl: '',
      companyName: rawDomain.trim(),
      title: '',
      description: '',
      statusCode: 0,
      reachable: false,
      error: msg,
      analyzedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      contacts: {
        emails: [],
        phones: [],
        socials: {},
        keyPages: {},
        hiring: { isHiringVisible: false },
        trust: { hasSecurityTxt: false, certifications: [], hasSpf: false },
      },
      techStack: [],
      techStackSummary: {},
      pricing: extractPricingSnapshot(''),
      aiReadiness: parseAiReadiness(null, false),
    };
  }

  const { domain, url } = normalized;

  // Fetch homepage, robots.txt, llms.txt, security.txt, and DNS in parallel for maximum speed
  const [homePage, robotsPage, llmsPage, securityTxtPage, dnsInfo] = await Promise.all([
    fetchPage(url, { timeoutMs, userAgent: options.userAgent }),
    fetchPage(`${url}/robots.txt`, { timeoutMs: Math.min(timeoutMs, 6_000), maxBytes: 100_000, userAgent: options.userAgent }),
    fetchPage(`${url}/llms.txt`, { timeoutMs: Math.min(timeoutMs, 6_000), maxBytes: 100_000, userAgent: options.userAgent }),
    fetchPage(`${url}/.well-known/security.txt`, { timeoutMs: Math.min(timeoutMs, 5_000), maxBytes: 50_000, userAgent: options.userAgent }),
    includeDns ? inspectDns(domain) : Promise.resolve(undefined),
  ]);

  if (!homePage.ok) {
    return {
      recordType: 'company_profile',
      domain,
      finalUrl: homePage.finalUrl,
      companyName: inferCompanyName(domain, ''),
      title: '',
      description: '',
      statusCode: homePage.status,
      reachable: false,
      error: homePage.error ?? `HTTP ${homePage.status}`,
      analyzedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      contacts: {
        emails: [],
        phones: [],
        socials: {},
        keyPages: {},
        hiring: { isHiringVisible: false },
        trust: {
          hasSecurityTxt: false,
          certifications: [],
          dmarcPolicy: dnsInfo?.dmarcPolicy,
          hasSpf: dnsInfo?.hasSpf ?? false,
        },
      },
      techStack: detectTechStack([], dnsInfo).items,
      techStackSummary: detectTechStack([], dnsInfo).summary,
      pricing: extractPricingSnapshot(''),
      aiReadiness: parseAiReadiness(robotsPage.ok ? robotsPage.html : null, false),
    };
  }

  const $home = cheerio.load(homePage.html);
  const title = $home('title').first().text().replace(/\s+/g, ' ').trim();
  const description =
    $home('meta[name="description"]').attr('content')?.trim() ||
    $home('meta[property="og:description"]').attr('content')?.trim() ||
    '';
  const ogSiteName = $home('meta[property="og:site_name"]').attr('content')?.trim();
  const hasJsonLd = $home('script[type="application/ld+json"]').length > 0;
  const companyName = inferCompanyName(domain, title, ogSiteName);

  const discovered = discoverKeyPages(homePage.html, homePage.finalUrl);
  const origin = new URL(homePage.finalUrl).origin;

  // Fetch pricing + key B2B subpages in parallel
  const subpageTargets: Array<{ kind: 'pricing' | 'contact' | 'about' | 'security'; url: string }> = [];
  if (includeSubpages) {
    subpageTargets.push({ kind: 'pricing', url: discovered.pricing ?? `${origin}/pricing` });
    if (discovered.contact) subpageTargets.push({ kind: 'contact', url: discovered.contact });
    if (discovered.about && discovered.about !== discovered.contact) {
      subpageTargets.push({ kind: 'about', url: discovered.about });
    }
    if (discovered.security) subpageTargets.push({ kind: 'security', url: discovered.security });
  }

  const subpageResults = await Promise.all(
    subpageTargets.map(async (target) => ({
      kind: target.kind,
      page: await fetchPage(target.url, { timeoutMs: Math.min(timeoutMs, 10_000), userAgent: options.userAgent }),
    })),
  );

  let pricingPage = subpageResults.find((r) => r.kind === 'pricing')?.page;
  // Fallback to /plans if /pricing returned 404 and wasn't explicitly discovered
  if (includeSubpages && (!pricingPage || !pricingPage.ok) && !discovered.pricing) {
    const plansFallback = await fetchPage(`${origin}/plans`, {
      timeoutMs: Math.min(timeoutMs, 8_000),
      userAgent: options.userAgent,
    });
    if (plansFallback.ok) {
      pricingPage = plansFallback;
    }
  }

  const allPages: FetchedPage[] = [homePage, ...subpageResults.map((r) => r.page)];
  if (pricingPage && !allPages.includes(pricingPage)) {
    allPages.push(pricingPage);
  }

  const hasLlmsTxt =
    llmsPage.ok && llmsPage.html.trim().length > 20 && !/<html[\s>]/i.test(llmsPage.html.slice(0, 300));
  const hasSecurityTxt =
    securityTxtPage.ok &&
    /contact:/i.test(securityTxtPage.html) &&
    !/<html[\s>]/i.test(securityTxtPage.html.slice(0, 300));

  const aiReadiness = parseAiReadiness(
    robotsPage.ok ? robotsPage.html : null,
    hasLlmsTxt,
    hasLlmsTxt ? llmsPage.finalUrl : undefined,
    hasJsonLd,
  );

  const contacts = extractContactSignals(allPages, discovered, {
    hasSecurityTxt,
    dmarcPolicy: dnsInfo?.dmarcPolicy,
    hasSpf: dnsInfo?.hasSpf ?? false,
  });

  if (pricingPage?.ok && !contacts.keyPages.pricing) {
    contacts.keyPages.pricing = pricingPage.finalUrl;
  }

  const { items: techStack, summary: techStackSummary } = detectTechStack(allPages, dnsInfo);

  const pricingHtml = pricingPage?.ok ? pricingPage.html : homePage.html;
  const pricingSourceUrl = pricingPage?.ok ? pricingPage.finalUrl : homePage.finalUrl;
  const pricing = extractPricingSnapshot(pricingHtml, pricingSourceUrl);

  return {
    recordType: 'company_profile',
    domain,
    finalUrl: homePage.finalUrl,
    companyName,
    title,
    description,
    statusCode: homePage.status,
    reachable: true,
    analyzedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    contacts,
    techStack,
    techStackSummary,
    pricing,
    aiReadiness,
  };
}

/**
 * Analyzes multiple domains with bounded concurrency to stay fast and memory-safe.
 */
export async function analyzeDomains(
  domains: string[],
  options: AnalyzeOptions & { concurrency?: number } = {},
): Promise<CompanyProfile[]> {
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 5, 15));
  const results: CompanyProfile[] = new Array(domains.length);
  let cursor = 0;

  const workers = Array.from({ length: Math.min(concurrency, domains.length) }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= domains.length) break;
      results[idx] = await analyzeDomain(domains[idx], options);
    }
  });

  await Promise.all(workers);
  return results;
}
