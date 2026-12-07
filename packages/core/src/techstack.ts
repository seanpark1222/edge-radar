import * as dns from 'node:dns/promises';
import type { FetchedPage, TechCategory, TechStackItem } from './types.js';

interface TechSignature {
  name: string;
  category: TechCategory;
  htmlPatterns?: RegExp[];
  headerPatterns?: Array<{ header: string; valueRe?: RegExp }>;
  dnsTxtPatterns?: RegExp[];
  dnsMxPatterns?: RegExp[];
}

/**
 * Curated 60+ B2B SaaS, Billing, CRM, Analytics, Infrastructure & DevTools signatures.
 */
const TECH_SIGNATURES: TechSignature[] = [
  // Payments & Billing
  { name: 'Stripe', category: 'Payments & Billing', htmlPatterns: [/js\.stripe\.com|stripe-js|checkout\.stripe\.com/i], dnsTxtPatterns: [/stripe-verification=/i] },
  { name: 'Paddle', category: 'Payments & Billing', htmlPatterns: [/cdn\.paddle\.com|paddle\.js/i] },
  { name: 'Lemon Squeezy', category: 'Payments & Billing', htmlPatterns: [/lemonsqueezy\.com\/js\/lemon\.js|assets\.lemonsqueezy\.com/i] },
  { name: 'Chargebee', category: 'Payments & Billing', htmlPatterns: [/js\.chargebee\.com|chargebee\.com/i] },
  { name: 'Recurly', category: 'Payments & Billing', htmlPatterns: [/js\.recurly\.com/i] },
  { name: 'PayPal', category: 'Payments & Billing', htmlPatterns: [/paypal\.com\/sdk\/js|paypalobjects\.com/i] },
  { name: 'Braintree', category: 'Payments & Billing', htmlPatterns: [/js\.braintreegateway\.com/i] },
  { name: 'Polar', category: 'Payments & Billing', htmlPatterns: [/api\.polar\.sh|buy\.polar\.sh|polar\.sh\/checkout/i] },

  // CRM & Sales
  { name: 'HubSpot', category: 'CRM & Sales', htmlPatterns: [/js\.hs-scripts\.com|js\.hsforms\.net|js\.hubspot\.com|hs-analytics/i], dnsTxtPatterns: [/hubspot-developer-verification|hs-domain-verification/i] },
  { name: 'Salesforce', category: 'CRM & Sales', htmlPatterns: [/force\.com|pardot\.com|sfdcstatic\.com/i], dnsTxtPatterns: [/salesforce\.com|pardot/i] },
  { name: 'Marketo', category: 'CRM & Sales', htmlPatterns: [/munchkin\.marketo\.net|mktoresp\.com/i] },
  { name: 'Chili Piper', category: 'CRM & Sales', htmlPatterns: [/js\.chilipiper\.com/i] },
  { name: 'Calendly', category: 'CRM & Sales', htmlPatterns: [/assets\.calendly\.com|calendly\.com\/assets/i] },
  { name: 'Clearbit', category: 'CRM & Sales', htmlPatterns: [/tag\.clearbitscripts\.com|reveal\.clearbit\.com/i] },
  { name: '6sense', category: 'CRM & Sales', htmlPatterns: [/j\.6sc\.co|6sense\.com/i] },
  { name: 'Apollo.io', category: 'CRM & Sales', htmlPatterns: [/assets\.apollo\.io/i] },
  { name: 'Qualified', category: 'CRM & Sales', htmlPatterns: [/js\.qualified\.com/i] },

  // Marketing & Analytics
  { name: 'Google Analytics 4', category: 'Marketing & Analytics', htmlPatterns: [/googletagmanager\.com\/gtag\/js|G-[A-Z0-9]{8,}/i] },
  { name: 'Google Tag Manager', category: 'Marketing & Analytics', htmlPatterns: [/googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]{5,}/i] },
  { name: 'Segment', category: 'Marketing & Analytics', htmlPatterns: [/cdn\.segment\.com\/analytics\.js|analytics\.load\(/i] },
  { name: 'PostHog', category: 'Marketing & Analytics', htmlPatterns: [/posthog\.com|app\.posthog\.com|us\.i\.posthog\.com|eu\.i\.posthog\.com/i] },
  { name: 'Mixpanel', category: 'Marketing & Analytics', htmlPatterns: [/cdn\.mxpnl\.com|mixpanel\.com\/lib/i] },
  { name: 'Amplitude', category: 'Marketing & Analytics', htmlPatterns: [/cdn\.amplitude\.com|api2\.amplitude\.com/i] },
  { name: 'Plausible', category: 'Marketing & Analytics', htmlPatterns: [/plausible\.io\/js\//i] },
  { name: 'Fathom Analytics', category: 'Marketing & Analytics', htmlPatterns: [/cdn\.usefathom\.com/i] },
  { name: 'Hotjar', category: 'Marketing & Analytics', htmlPatterns: [/static\.hotjar\.com/i] },
  { name: 'Microsoft Clarity', category: 'Marketing & Analytics', htmlPatterns: [/clarity\.ms\/tag\//i] },
  { name: 'FullStory', category: 'Marketing & Analytics', htmlPatterns: [/edge\.fullstory\.com|fullstory\.com\/s\/fs\.js/i] },
  { name: 'Meta Pixel', category: 'Marketing & Analytics', htmlPatterns: [/connect\.facebook\.net\/.*\/fbevents\.js/i] },
  { name: 'LinkedIn Insight Tag', category: 'Marketing & Analytics', htmlPatterns: [/snap\.licdn\.com\/li\.lms-analytics/i] },
  { name: 'LaunchDarkly', category: 'Marketing & Analytics', htmlPatterns: [/launchdarkly\.com/i] },
  { name: 'Optimizely', category: 'Marketing & Analytics', htmlPatterns: [/cdn\.optimizely\.com/i] },

  // Customer Support
  { name: 'Intercom', category: 'Customer Support', htmlPatterns: [/widget\.intercom\.io|intercomcdn\.com/i] },
  { name: 'Zendesk', category: 'Customer Support', htmlPatterns: [/static\.zdassets\.com|zendesk\.com\/embeddable/i] },
  { name: 'Crisp', category: 'Customer Support', htmlPatterns: [/client\.crisp\.chat/i] },
  { name: 'Drift', category: 'Customer Support', htmlPatterns: [/js\.driftt\.com/i] },
  { name: 'Freshdesk', category: 'Customer Support', htmlPatterns: [/widget\.freshworks\.com|freshdesk\.com/i] },
  { name: 'Help Scout', category: 'Customer Support', htmlPatterns: [/beacon-v2\.helpscout\.net/i] },
  { name: 'Plain', category: 'Customer Support', htmlPatterns: [/chat\.cdn-plain\.com/i] },

  // Hosting & CDN
  { name: 'Cloudflare', category: 'Hosting & CDN', headerPatterns: [{ header: 'cf-ray' }, { header: 'server', valueRe: /cloudflare/i }] },
  { name: 'Vercel', category: 'Hosting & CDN', headerPatterns: [{ header: 'x-vercel-id' }, { header: 'server', valueRe: /vercel/i }] },
  { name: 'Netlify', category: 'Hosting & CDN', headerPatterns: [{ header: 'x-nf-request-id' }, { header: 'server', valueRe: /netlify/i }] },
  { name: 'AWS CloudFront', category: 'Hosting & CDN', headerPatterns: [{ header: 'x-amz-cf-id' }, { header: 'via', valueRe: /cloudfront/i }] },
  { name: 'Fastly', category: 'Hosting & CDN', headerPatterns: [{ header: 'x-served-by', valueRe: /cache-/i }, { header: 'x-fastly-request-id' }] },
  { name: 'Akamai', category: 'Hosting & CDN', headerPatterns: [{ header: 'x-akamai-transformed' }, { header: 'server', valueRe: /akamaighost/i }] },
  { name: 'Fly.io', category: 'Hosting & CDN', headerPatterns: [{ header: 'fly-request-id' }] },
  { name: 'Render', category: 'Hosting & CDN', headerPatterns: [{ header: 'x-render-origin-server' }] },

  // Frontend & CMS
  { name: 'Next.js', category: 'Frontend & CMS', htmlPatterns: [/__NEXT_DATA__|\/_next\/static\//i], headerPatterns: [{ header: 'x-powered-by', valueRe: /next\.js/i }] },
  { name: 'Webflow', category: 'Frontend & CMS', htmlPatterns: [/website-files\.com|webflow\.js|content="Webflow"/i] },
  { name: 'Framer', category: 'Frontend & CMS', htmlPatterns: [/framerusercontent\.com|content="Framer/i] },
  { name: 'Shopify', category: 'Frontend & CMS', htmlPatterns: [/cdn\.shopify\.com|Shopify\.theme/i], headerPatterns: [{ header: 'x-shopify-stage' }] },
  { name: 'WordPress', category: 'Frontend & CMS', htmlPatterns: [/\/wp-content\/|\/wp-includes\/|content="WordPress/i] },
  { name: 'Nuxt.js', category: 'Frontend & CMS', htmlPatterns: [/__NUXT__|\/_nuxt\//i] },
  { name: 'Astro', category: 'Frontend & CMS', htmlPatterns: [/content="Astro|astro-island/i] },
  { name: 'Contentful', category: 'Frontend & CMS', htmlPatterns: [/ctfassets\.net/i] },
  { name: 'Sanity', category: 'Frontend & CMS', htmlPatterns: [/cdn\.sanity\.io/i] },
  { name: 'Ghost', category: 'Frontend & CMS', htmlPatterns: [/content="Ghost\s/i], headerPatterns: [{ header: 'x-powered-by', valueRe: /ghost/i }] },

  // Auth & Identity
  { name: 'Auth0', category: 'Auth & Identity', htmlPatterns: [/cdn\.auth0\.com|auth0\.com\/js/i] },
  { name: 'Clerk', category: 'Auth & Identity', htmlPatterns: [/clerk\.browser\.js|clerk\.accounts\.dev/i] },
  { name: 'Okta', category: 'Auth & Identity', htmlPatterns: [/oktacdn\.com/i], dnsTxtPatterns: [/okta-verification/i] },
  { name: 'WorkOS', category: 'Auth & Identity', htmlPatterns: [/api\.workos\.com|cdn\.workos\.com/i] },
  { name: 'Supabase', category: 'Auth & Identity', htmlPatterns: [/[a-z0-9-]+\.supabase\.co\/(rest|auth|storage|realtime|functions)|@supabase\/supabase-js/i] },

  // Monitoring & DevTools
  { name: 'Sentry', category: 'Monitoring & DevTools', htmlPatterns: [/browser\.sentry-cdn\.com|sentry\.io\/api/i] },
  { name: 'Datadog RUM', category: 'Monitoring & DevTools', htmlPatterns: [/datadoghq-browser-agent\.com|dd-rum/i] },
  { name: 'LogRocket', category: 'Monitoring & DevTools', htmlPatterns: [/cdn\.logrocket\.io|cdn\.lr-ingest\.io/i] },
  { name: 'Statuspage', category: 'Monitoring & DevTools', htmlPatterns: [/statuspage\.io/i] },
  { name: 'Cookiebot', category: 'Monitoring & DevTools', htmlPatterns: [/consent\.cookiebot\.com/i] },
  { name: 'OneTrust Cookie', category: 'Monitoring & DevTools', htmlPatterns: [/cdn\.cookielaw\.org/i] },

  // Email & DNS
  { name: 'Google Workspace', category: 'Email & DNS', dnsMxPatterns: [/google\.com|googlemail\.com/i], dnsTxtPatterns: [/google-site-verification=/i] },
  { name: 'Microsoft 365', category: 'Email & DNS', dnsMxPatterns: [/mail\.protection\.outlook\.com/i], dnsTxtPatterns: [/MS=ms\d+/i] },
  { name: 'Proton Mail', category: 'Email & DNS', dnsMxPatterns: [/protonmail\.ch/i] },
  { name: 'SendGrid', category: 'Email & DNS', dnsTxtPatterns: [/include:sendgrid\.net/i] },
  { name: 'Resend', category: 'Email & DNS', dnsTxtPatterns: [/resend\.com/i] },
  { name: 'Atlassian Verified', category: 'Email & DNS', dnsTxtPatterns: [/atlassian-domain-verification=/i] },
  { name: 'OpenAI Domain Verified', category: 'Email & DNS', dnsTxtPatterns: [/openai-domain-verification=/i] },
  { name: 'Anthropic Domain Verified', category: 'Email & DNS', dnsTxtPatterns: [/anthropic-domain-verification=/i] },
];

export interface DnsInspectionResult {
  mxHosts: string[];
  txtRecords: string[];
  dmarcPolicy: 'reject' | 'quarantine' | 'none' | 'missing';
  hasSpf: boolean;
}

export async function inspectDns(domain: string): Promise<DnsInspectionResult> {
  const result: DnsInspectionResult = {
    mxHosts: [],
    txtRecords: [],
    dmarcPolicy: 'missing',
    hasSpf: false,
  };

  const [mxRes, txtRes, dmarcRes] = await Promise.allSettled([
    dns.resolveMx(domain),
    dns.resolveTxt(domain),
    dns.resolveTxt(`_dmarc.${domain}`),
  ]);

  if (mxRes.status === 'fulfilled') {
    result.mxHosts = mxRes.value.map((r) => r.exchange.toLowerCase());
  }

  if (txtRes.status === 'fulfilled') {
    result.txtRecords = txtRes.value.map((chunks) => chunks.join(''));
    result.hasSpf = result.txtRecords.some((txt) => txt.toLowerCase().startsWith('v=spf1'));
  }

  if (dmarcRes.status === 'fulfilled') {
    const joined = dmarcRes.value.map((chunks) => chunks.join('')).join(' ');
    const match = joined.match(/\bp=(reject|quarantine|none)\b/i);
    if (match?.[1]) {
      result.dmarcPolicy = match[1].toLowerCase() as 'reject' | 'quarantine' | 'none';
    }
  }

  return result;
}

export function detectTechStack(pages: FetchedPage[], dnsResult?: DnsInspectionResult): {
  items: TechStackItem[];
  summary: Record<string, string[]>;
} {
  const found = new Map<string, TechStackItem>();

  const combinedHtml = pages
    .filter((p) => p.ok && p.html)
    .map((p) => p.html)
    .join('\n');

  const allHeaders: Record<string, string> = {};
  for (const page of pages) {
    if (!page.ok) continue;
    for (const [k, v] of Object.entries(page.headers)) {
      allHeaders[k.toLowerCase()] = v;
    }
  }

  const mxJoined = (dnsResult?.mxHosts ?? []).join('\n');
  const txtJoined = (dnsResult?.txtRecords ?? []).join('\n');

  for (const sig of TECH_SIGNATURES) {
    let evidence: string | null = null;
    let confidence: 'high' | 'medium' = 'high';

    if (sig.headerPatterns) {
      for (const hp of sig.headerPatterns) {
        const val = allHeaders[hp.header.toLowerCase()];
        if (val && (!hp.valueRe || hp.valueRe.test(val))) {
          evidence = `HTTP header: ${hp.header}`;
          confidence = 'high';
          break;
        }
      }
    }

    if (!evidence && sig.htmlPatterns) {
      for (const re of sig.htmlPatterns) {
        const match = combinedHtml.match(re);
        if (match) {
          evidence = `HTML signature: ${match[0].slice(0, 60)}`;
          confidence = 'high';
          break;
        }
      }
    }

    if (!evidence && sig.dnsMxPatterns && mxJoined) {
      for (const re of sig.dnsMxPatterns) {
        if (re.test(mxJoined)) {
          evidence = 'DNS MX record';
          confidence = 'high';
          break;
        }
      }
    }

    if (!evidence && sig.dnsTxtPatterns && txtJoined) {
      for (const re of sig.dnsTxtPatterns) {
        if (re.test(txtJoined)) {
          evidence = 'DNS TXT record';
          confidence = 'medium';
          break;
        }
      }
    }

    if (evidence) {
      found.set(sig.name, {
        name: sig.name,
        category: sig.category,
        confidence,
        evidence,
      });
    }
  }

  const items = Array.from(found.values()).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  const summary: Record<string, string[]> = {};
  for (const item of items) {
    if (!summary[item.category]) summary[item.category] = [];
    summary[item.category].push(item.name);
  }

  return { items, summary };
}
