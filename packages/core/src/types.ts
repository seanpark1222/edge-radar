export type EmailRole = 'sales' | 'support' | 'security' | 'press' | 'hr' | 'legal' | 'general';

export interface CategorizedEmail {
  email: string;
  role: EmailRole;
  sourceUrl: string;
}

export interface SocialProfiles {
  linkedin?: string;
  x?: string;
  github?: string;
  youtube?: string;
  discord?: string;
  instagram?: string;
}

export interface HiringSignals {
  careersUrl?: string;
  atsProvider?: string;
  isHiringVisible: boolean;
}

export interface TrustSignals {
  trustCenterUrl?: string;
  trustProvider?: string;
  hasSecurityTxt: boolean;
  certifications: string[];
  dmarcPolicy?: 'reject' | 'quarantine' | 'none' | 'missing';
  hasSpf: boolean;
}

export interface AiReadinessSignals {
  hasLlmsTxt: boolean;
  llmsTxtUrl?: string;
  robotsTxtPresent: boolean;
  aiCrawlers: Record<string, 'allowed' | 'blocked' | 'unspecified'>;
  readinessScore: number; // 0..100
}

export interface ContactSignals {
  emails: CategorizedEmail[];
  phones: string[];
  socials: SocialProfiles;
  keyPages: {
    pricing?: string;
    about?: string;
    contact?: string;
    careers?: string;
    security?: string;
    docs?: string;
    changelog?: string;
  };
  hiring: HiringSignals;
  trust: TrustSignals;
}

export type TechCategory =
  | 'Payments & Billing'
  | 'CRM & Sales'
  | 'Marketing & Analytics'
  | 'Customer Support'
  | 'Hosting & CDN'
  | 'Frontend & CMS'
  | 'Auth & Identity'
  | 'Email & DNS'
  | 'Monitoring & DevTools';

export interface TechStackItem {
  name: string;
  category: TechCategory;
  confidence: 'high' | 'medium';
  evidence: string;
}

export interface PricingTier {
  name: string;
  priceMonthly: number | null;
  priceAnnual: number | null;
  currency: string;
  unit: string;
  rawPriceText: string;
  isCustomContact: boolean;
  isFree: boolean;
  highlights: string[];
}

export interface PricingSnapshot {
  pricingUrl?: string;
  detected: boolean;
  currencies: string[];
  hasFreePlan: boolean;
  hasFreeTrial: boolean;
  hasEnterpriseCustom: boolean;
  hasUsageBased: boolean;
  hasAnnualDiscount: boolean;
  lowestPaidMonthlyPrice: number | null;
  highestPaidMonthlyPrice: number | null;
  tiers: PricingTier[];
  contentHash: string;
  capturedAt: string;
  excerpt: string;
}

export type PricingChangeType =
  | 'price_increase'
  | 'price_decrease'
  | 'tier_added'
  | 'tier_removed'
  | 'model_changed'
  | 'copy_changed';

export interface PricingChangeItem {
  type: PricingChangeType;
  tierName?: string;
  field?: string;
  previousValue?: string | number | boolean | null;
  currentValue?: string | number | boolean | null;
  deltaPercent?: number | null;
  description: string;
}

export interface PricingDiff {
  domain: string;
  hasBaseline: boolean;
  hasChanges: boolean;
  severity: 'high' | 'medium' | 'low' | 'none';
  changes: PricingChangeItem[];
  summary: string;
  previousCapturedAt?: string;
  currentCapturedAt: string;
}

export interface CompanyProfile {
  recordType: 'company_profile';
  domain: string;
  finalUrl: string;
  companyName: string;
  title: string;
  description: string;
  statusCode: number;
  reachable: boolean;
  error?: string;
  analyzedAt: string;
  durationMs: number;
  contacts: ContactSignals;
  techStack: TechStackItem[];
  techStackSummary: Record<string, string[]>;
  pricing: PricingSnapshot;
  aiReadiness: AiReadinessSignals;
  pricingDiff?: PricingDiff;
  aiInsights?: ByokAiSummary;
}

export interface BattlecardReport {
  recordType: 'battlecard';
  generatedAt: string;
  primaryDomain?: string;
  domains: string[];
  pricingMatrix: Array<{
    domain: string;
    companyName: string;
    pricingUrl?: string;
    hasFreePlan: boolean;
    hasFreeTrial: boolean;
    hasEnterpriseCustom: boolean;
    lowestPaidMonthlyPrice: number | null;
    currency: string;
    tierNames: string[];
  }>;
  sharedTech: string[];
  uniqueTechByDomain: Record<string, string[]>;
  trustComparison: Array<{
    domain: string;
    trustProvider?: string;
    certifications: string[];
    dmarcPolicy?: string;
    hasSecurityTxt: boolean;
    atsProvider?: string;
  }>;
  aiReadinessComparison: Array<{
    domain: string;
    readinessScore: number;
    hasLlmsTxt: boolean;
  }>;
  keyTakeaways: string[];
  markdown: string;
  aiBattlecardNote?: string;
}

export interface ByokAiOptions {
  provider: 'openai' | 'gemini';
  apiKey: string;
  model?: string;
}

export interface ByokAiSummary {
  provider: 'openai' | 'gemini';
  model: string;
  positioningSummary: string;
  salesTalkingPoints: string[];
  icpGuess: string;
}

export interface AnalyzeOptions {
  timeoutMs?: number;
  includeSubpages?: boolean;
  includeDns?: boolean;
  userAgent?: string;
}

export interface FetchedPage {
  url: string;
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
  html: string;
  ok: boolean;
  error?: string;
}
