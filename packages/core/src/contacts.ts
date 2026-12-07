import * as cheerio from 'cheerio';
import type {
  CategorizedEmail,
  ContactSignals,
  EmailRole,
  FetchedPage,
  HiringSignals,
  SocialProfiles,
  TrustSignals,
} from './types.js';
import type { DiscoveredPages } from './crawler.js';

const EMAIL_RE = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12}\b/g;
const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g;

const IGNORED_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.org',
  'sentry.io',
  'ingest.sentry.io',
  'wixpress.com',
  'w3.org',
  'schema.org',
  'yourdomain.com',
  'domain.com',
  'email.com',
]);

const IGNORED_EMAIL_EXTENSIONS = /\.(png|jpg|jpeg|gif|svg|webp|ico|css|js|woff2?|ttf|map)$/i;

function classifyEmailRole(email: string): EmailRole {
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  if (/^(sales|enterprise|partnerships?|bizdev|bd|demo|revenue|growth)/.test(local)) return 'sales';
  if (/^(support|help|care|cs|success|service|billing)/.test(local)) return 'support';
  if (/^(security|sec|infosec|trust|abuse|vuln|bugbounty)/.test(local)) return 'security';
  if (/^(press|media|pr|news|communications?)/.test(local)) return 'press';
  if (/^(hr|jobs?|careers?|recruiting|talent|people)/.test(local)) return 'hr';
  if (/^(legal|privacy|dpo|gdpr|compliance|dmca)/.test(local)) return 'legal';
  return 'general';
}

function isValidEmail(email: string): boolean {
  const lower = email.toLowerCase();
  if (lower.length > 100) return false;
  if (IGNORED_EMAIL_EXTENSIONS.test(lower)) return false;
  const domain = lower.split('@')[1];
  if (!domain || IGNORED_EMAIL_DOMAINS.has(domain)) return false;
  if (lower.includes('noreply') || lower.includes('no-reply')) return false;
  return true;
}

const ATS_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: 'Greenhouse', re: /greenhouse\.io/i },
  { name: 'Lever', re: /jobs\.lever\.co|lever\.co/i },
  { name: 'Ashby', re: /ashbyhq\.com/i },
  { name: 'Workable', re: /workable\.com/i },
  { name: 'SmartRecruiters', re: /smartrecruiters\.com/i },
  { name: 'BambooHR', re: /bamboohr\.com/i },
  { name: 'Workday', re: /myworkdayjobs\.com/i },
  { name: 'Rippling', re: /ats\.rippling\.com/i },
  { name: 'Wellfound', re: /wellfound\.com|angel\.co/i },
];

const TRUST_PROVIDERS: Array<{ name: string; re: RegExp }> = [
  { name: 'Vanta', re: /vanta\.com|trust\.vanta|powered by vanta/i },
  { name: 'Drata', re: /drata\.com|app\.drata|powered by drata/i },
  { name: 'SafeBase', re: /safebase\.io|powered by safebase/i },
  { name: 'Secureframe', re: /secureframe\.com/i },
  { name: 'Conveyor', re: /conveyor\.com/i },
  { name: 'Whistic', re: /whistic\.com/i },
  { name: 'OneTrust', re: /onetrust\.com/i },
];

const CERTIFICATION_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: 'SOC 2 Type II', re: /\bSOC\s*2\s*Type\s*(II|2)\b/i },
  { label: 'SOC 2', re: /\bSOC\s*2\b/i },
  { label: 'ISO 27001', re: /\bISO[\s/-]*27001\b/i },
  { label: 'GDPR', re: /\bGDPR\b/i },
  { label: 'HIPAA', re: /\bHIPAA\b/i },
  { label: 'PCI DSS', re: /\bPCI[\s-]*DSS\b/i },
  { label: 'CCPA', re: /\bCCPA\b/i },
  { label: 'FedRAMP', re: /\bFedRAMP\b/i },
];

export function extractContactSignals(
  pages: FetchedPage[],
  discoveredPages: DiscoveredPages,
  options: {
    hasSecurityTxt: boolean;
    dmarcPolicy?: 'reject' | 'quarantine' | 'none' | 'missing';
    hasSpf: boolean;
  },
): ContactSignals {
  const emailMap = new Map<string, CategorizedEmail>();
  const phoneSet = new Set<string>();
  const socials: SocialProfiles = {};
  const certifications = new Set<string>();
  let atsProvider: string | undefined;
  let trustProvider: string | undefined;
  let trustCenterUrl: string | undefined = discoveredPages.security;

  for (const page of pages) {
    if (!page.ok || !page.html) continue;
    const $ = cheerio.load(page.html);

    // 1. Inspect links for mailto:, tel:, socials, ATS, and trust centers
    $('a[href]').each((_, el) => {
      const href = $(el).attr('href')?.trim();
      if (!href) return;

      if (href.toLowerCase().startsWith('mailto:')) {
        const raw = href.slice(7).split('?')[0]?.trim().toLowerCase();
        if (raw && isValidEmail(raw) && !emailMap.has(raw)) {
          emailMap.set(raw, { email: raw, role: classifyEmailRole(raw), sourceUrl: page.finalUrl });
        }
        return;
      }

      if (href.toLowerCase().startsWith('tel:')) {
        const cleaned = href.slice(4).replace(/[^\d+\s()-]/g, '').trim();
        if (cleaned.replace(/\D/g, '').length >= 10) {
          phoneSet.add(cleaned);
        }
        return;
      }

      // Socials
      if (!socials.linkedin && /linkedin\.com\/company\//i.test(href)) socials.linkedin = href;
      if (!socials.x && /(twitter\.com|x\.com)\/[a-zA-Z0-9_]+/i.test(href) && !/\/(intent|share|status)\b/i.test(href)) {
        socials.x = href;
      }
      if (!socials.github && /github\.com\/[a-zA-Z0-9_-]+(\/)?$/i.test(href)) socials.github = href;
      if (!socials.youtube && /youtube\.com\/(@|channel\/|c\/)/i.test(href)) socials.youtube = href;
      if (!socials.discord && /discord\.(gg|com\/invite)\//i.test(href)) socials.discord = href;
      if (!socials.instagram && /instagram\.com\/[a-zA-Z0-9._]+/i.test(href)) socials.instagram = href;

      // ATS detection
      if (!atsProvider) {
        for (const ats of ATS_PATTERNS) {
          if (ats.re.test(href)) {
            atsProvider = ats.name;
            break;
          }
        }
      }

      // Trust center links
      if (/^https?:\/\/(trust|security)\./i.test(href)) {
        trustCenterUrl = href;
      }
      if (!trustProvider) {
        for (const tp of TRUST_PROVIDERS) {
          if (tp.re.test(href)) {
            trustProvider = tp.name;
            if (!trustCenterUrl) trustCenterUrl = href;
            break;
          }
        }
      }
    });

    // 2. Visible text scanning (strip scripts/styles first and keep spaces across tag boundaries)
    $('script, style, noscript, svg').remove();
    const bodyHtml = $('body').html() ?? '';
    const visibleText = bodyHtml.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ');

    const textEmails = visibleText.match(EMAIL_RE) ?? [];
    for (const raw of textEmails) {
      const lower = raw.toLowerCase();
      if (isValidEmail(lower) && !emailMap.has(lower)) {
        emailMap.set(lower, { email: lower, role: classifyEmailRole(lower), sourceUrl: page.finalUrl });
      }
    }

    const textPhones = visibleText.match(PHONE_RE) ?? [];
    for (const phone of textPhones.slice(0, 3)) {
      const digits = phone.replace(/\D/g, '');
      if (digits.length >= 10 && digits.length <= 15 && !/^0+$/.test(digits)) {
        phoneSet.add(phone.trim());
      }
    }

    // Certifications & trust providers from text + raw HTML
    const combinedText = `${visibleText}\n${page.finalUrl}`;
    for (const cert of CERTIFICATION_PATTERNS) {
      if (cert.re.test(combinedText)) {
        certifications.add(cert.label);
      }
    }
    if (!trustProvider) {
      for (const tp of TRUST_PROVIDERS) {
        if (tp.re.test(page.html)) {
          trustProvider = tp.name;
          break;
        }
      }
    }
    if (!atsProvider) {
      for (const ats of ATS_PATTERNS) {
        if (ats.re.test(page.html)) {
          atsProvider = ats.name;
          break;
        }
      }
    }
  }

  // Deduplicate SOC 2 if SOC 2 Type II is already present
  if (certifications.has('SOC 2 Type II')) {
    certifications.delete('SOC 2');
  }

  const hiring: HiringSignals = {
    careersUrl: discoveredPages.careers,
    atsProvider,
    isHiringVisible: Boolean(discoveredPages.careers || atsProvider),
  };

  const trust: TrustSignals = {
    trustCenterUrl,
    trustProvider,
    hasSecurityTxt: options.hasSecurityTxt,
    certifications: Array.from(certifications),
    dmarcPolicy: options.dmarcPolicy,
    hasSpf: options.hasSpf,
  };

  return {
    emails: Array.from(emailMap.values()).slice(0, 15),
    phones: Array.from(phoneSet).slice(0, 5),
    socials,
    keyPages: discoveredPages,
    hiring,
    trust,
  };
}
