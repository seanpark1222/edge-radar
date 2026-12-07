import * as dns from 'node:dns/promises';
import * as net from 'node:net';
import * as cheerio from 'cheerio';
import type { AiReadinessSignals, FetchedPage } from './types.js';

const DEFAULT_USER_AGENT =
  'EdgeRadarBot/1.0 (+https://github.com/edgeradar/edge-radar; B2B public metadata analyzer)';
const MAX_RESPONSE_BYTES = 1_500_000; // 1.5 MB cap to keep memory footprint tiny (256 MB Actor-safe)

/**
 * Normalizes a raw domain or URL string into a clean hostname + canonical https URL.
 * Throws if the input is malformed or targets a private/internal network address (SSRF protection).
 */
export function normalizeDomain(input: string): { domain: string; url: string } {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Empty domain provided');
  }

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    throw new Error(`Invalid domain or URL: "${input}"`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol: ${parsed.protocol}`);
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname || !hostname.includes('.') || isBlockedHost(hostname)) {
    throw new Error(`Blocked or invalid hostname: "${hostname}"`);
  }

  const cleanDomain = hostname.replace(/^www\./, '');
  return {
    domain: cleanDomain,
    url: `https://${hostname}`,
  };
}

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true; // link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // unique local
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true; // link-local
    }
    if (lower.startsWith('::ffff:')) {
      return isPrivateIp(lower.slice(7));
    }
    return false;
  }

  return true;
}

export function isBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }
  if (net.isIP(lower)) {
    return isPrivateIp(lower);
  }
  return false;
}

async function assertPublicDns(hostname: string): Promise<void> {
  if (isBlockedHost(hostname)) {
    throw new Error(`SSRF blocked host: ${hostname}`);
  }
  try {
    const addresses = await dns.lookup(hostname, { all: true });
    for (const addr of addresses) {
      if (isPrivateIp(addr.address)) {
        throw new Error(`SSRF blocked private IP resolution for ${hostname}`);
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('SSRF blocked')) {
      throw err;
    }
    // Allow fetch to report the DNS error naturally
  }
}

export async function fetchPage(
  url: string,
  options: { timeoutMs?: number; userAgent?: string; maxBytes?: number } = {},
): Promise<FetchedPage> {
  const timeoutMs = options.timeoutMs ?? 12_000;
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  const maxBytes = options.maxBytes ?? MAX_RESPONSE_BYTES;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { url, finalUrl: url, status: 0, headers: {}, html: '', ok: false, error: 'Invalid URL' };
  }

  try {
    await assertPublicDns(parsed.hostname);
  } catch (err) {
    return {
      url,
      finalUrl: url,
      status: 0,
      headers: {},
      html: '',
      ok: false,
      error: err instanceof Error ? err.message : 'Blocked host',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': userAgent,
        Accept: 'text/html,application/xhtml+xml,text/plain,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    const finalUrl = response.url || url;
    try {
      const finalHost = new URL(finalUrl).hostname;
      if (isBlockedHost(finalHost)) {
        return {
          url,
          finalUrl,
          status: 0,
          headers: {},
          html: '',
          ok: false,
          error: 'Redirected to blocked internal host',
        };
      }
    } catch {
      // ignore malformed finalUrl
    }

    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });

    const contentType = headers['content-type'] ?? '';
    const isTextLike =
      !contentType ||
      contentType.includes('text/') ||
      contentType.includes('html') ||
      contentType.includes('xml') ||
      contentType.includes('json');

    let html = '';
    if (isTextLike && response.body) {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            chunks.push(value.subarray(0, Math.max(0, value.byteLength - (total - maxBytes))));
            await reader.cancel().catch(() => {});
            break;
          }
          chunks.push(value);
        }
      }
      const combined = new Uint8Array(Math.min(total, maxBytes));
      let offset = 0;
      for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.byteLength;
      }
      html = new TextDecoder('utf-8', { fatal: false }).decode(combined);
    }

    return {
      url,
      finalUrl,
      status: response.status,
      headers,
      html,
      ok: response.status >= 200 && response.status < 400,
    };
  } catch (err) {
    const message =
      err instanceof Error
        ? err.name === 'AbortError'
          ? `Timeout after ${timeoutMs}ms`
          : err.message
        : String(err);
    return {
      url,
      finalUrl: url,
      status: 0,
      headers: {},
      html: '',
      ok: false,
      error: message,
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface DiscoveredPages {
  pricing?: string;
  about?: string;
  contact?: string;
  careers?: string;
  security?: string;
  docs?: string;
  changelog?: string;
}

/**
 * Discovers key B2B subpages directly from the homepage navigation & footer links.
 */
export function discoverKeyPages(html: string, baseUrl: string): DiscoveredPages {
  const $ = cheerio.load(html);
  const discovered: DiscoveredPages = {};
  let baseHost = '';
  try {
    baseHost = new URL(baseUrl).hostname.replace(/^www\./, '');
  } catch {
    return discovered;
  }

  const patterns: Array<{ key: keyof DiscoveredPages; pathRe: RegExp; textRe: RegExp; allowExternal?: boolean }> = [
    {
      key: 'pricing',
      pathRe: /\/(pricing|plans|packages|subscriptions?)(\/|$|\?)/i,
      textRe: /^\s*(pricing|plans|plans\s*&\s*pricing)\s*$/i,
    },
    {
      key: 'about',
      pathRe: /\/(about|about-us|company|team)(\/|$|\?)/i,
      textRe: /^\s*(about|about us|company)\s*$/i,
    },
    {
      key: 'contact',
      pathRe: /\/(contact|contact-us|support|get-in-touch|sales)(\/|$|\?)/i,
      textRe: /^\s*(contact|contact us|contact sales)\s*$/i,
    },
    {
      key: 'careers',
      pathRe: /\/(careers?|jobs?|hiring|join-us)(\/|$|\?)/i,
      textRe: /^\s*(careers?|jobs?|we['’]?re hiring|join us)\s*$/i,
      allowExternal: true,
    },
    {
      key: 'security',
      pathRe: /\/(security|trust|compliance|trust-center)(\/|$|\?)/i,
      textRe: /^\s*(security|trust|trust center|compliance)\s*$/i,
      allowExternal: true,
    },
    {
      key: 'docs',
      pathRe: /\/(docs?|documentation|developers?|api)(\/|$|\?)/i,
      textRe: /^\s*(docs|documentation|developers|api)\s*$/i,
      allowExternal: true,
    },
    {
      key: 'changelog',
      pathRe: /\/(changelog|releases|updates|whats-new)(\/|$|\?)/i,
      textRe: /^\s*(changelog|releases|what['’]?s new)\s*$/i,
      allowExternal: true,
    },
  ];

  let bestPricingScore = -1;

  $('a[href]').each((_, el) => {
    const rawHref = $(el).attr('href')?.trim();
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:') || rawHref.startsWith('javascript:')) {
      return;
    }

    let resolved: URL;
    try {
      resolved = new URL(rawHref, baseUrl);
    } catch {
      return;
    }
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;

    const linkHost = resolved.hostname.replace(/^www\./, '');
    const isSameOrg = linkHost === baseHost || linkHost.endsWith(`.${baseHost}`);
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    const pathname = resolved.pathname.toLowerCase();

    // Prioritize exact /pricing over generic /subscriptions or /billing sub-paths
    if (isSameOrg) {
      let pricingScore = -1;
      if (/^\/pricing\/?$/.test(pathname)) pricingScore = 100;
      else if (/^\/plans\/?$/.test(pathname)) pricingScore = 85;
      else if (/\/pricing(\/|$)/.test(pathname)) pricingScore = 75;
      else if (/^\s*(pricing|plans\s*&\s*pricing)\s*$/i.test(text)) pricingScore = 70;
      else if (/\/plans(\/|$)/.test(pathname)) pricingScore = 60;
      else if (/\/packages(\/|$)/.test(pathname)) pricingScore = 40;
      else if (/\/subscriptions?(\/|$)/.test(pathname)) pricingScore = 15;

      if (pricingScore > bestPricingScore) {
        bestPricingScore = pricingScore;
        discovered.pricing = resolved.href;
      }
    }

    for (const rule of patterns) {
      if (rule.key === 'pricing') continue;
      if (discovered[rule.key]) continue;
      if (!isSameOrg && !rule.allowExternal) continue;
      if (rule.pathRe.test(resolved.pathname) || (isSameOrg && rule.textRe.test(text))) {
        discovered[rule.key] = resolved.href;
      } else if (rule.key === 'security' && /^(trust|security)\./i.test(resolved.hostname)) {
        discovered.security = resolved.href;
      } else if (rule.key === 'careers' && /(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com)/i.test(resolved.hostname)) {
        discovered.careers = resolved.href;
      }
    }
  });

  return discovered;
}

const TRACKED_AI_BOTS = ['GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended'];

/**
 * Audits robots.txt AI crawler policies and checks for /llms.txt presence.
 */
export function parseAiReadiness(
  robotsText: string | null,
  hasLlmsTxt: boolean,
  llmsTxtUrl?: string,
  hasJsonLd = false,
): AiReadinessSignals {
  const aiCrawlers: Record<string, 'allowed' | 'blocked' | 'unspecified'> = {};
  for (const bot of TRACKED_AI_BOTS) {
    aiCrawlers[bot] = 'unspecified';
  }

  let robotsTxtPresent = false;
  if (robotsText && robotsText.trim().length > 0 && !/<html/i.test(robotsText.slice(0, 300))) {
    robotsTxtPresent = true;
    const lines = robotsText.split(/\r?\n/);
    let currentAgents: string[] = [];
    const rulesByAgent = new Map<string, { allowRoot: boolean; disallowRoot: boolean }>();

    for (const rawLine of lines) {
      const line = rawLine.replace(/#.*$/, '').trim();
      if (!line) {
        currentAgents = [];
        continue;
      }
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;
      const directive = line.slice(0, colonIdx).trim().toLowerCase();
      const value = line.slice(colonIdx + 1).trim();

      if (directive === 'user-agent') {
        currentAgents.push(value.toLowerCase());
      } else if (directive === 'disallow' || directive === 'allow') {
        for (const agent of currentAgents) {
          const entry = rulesByAgent.get(agent) ?? { allowRoot: false, disallowRoot: false };
          if (directive === 'disallow' && value === '/') entry.disallowRoot = true;
          if (directive === 'allow' && (value === '/' || value === '/*')) entry.allowRoot = true;
          rulesByAgent.set(agent, entry);
        }
      }
    }

    const wildcard = rulesByAgent.get('*');
    for (const bot of TRACKED_AI_BOTS) {
      const specific = rulesByAgent.get(bot.toLowerCase());
      if (specific) {
        aiCrawlers[bot] = specific.disallowRoot && !specific.allowRoot ? 'blocked' : 'allowed';
      } else if (wildcard) {
        aiCrawlers[bot] = wildcard.disallowRoot && !wildcard.allowRoot ? 'blocked' : 'allowed';
      }
    }
  }

  let score = 20; // base reachable score
  if (robotsTxtPresent) score += 15;
  if (hasLlmsTxt) score += 30;
  if (hasJsonLd) score += 15;
  const blockedCount = Object.values(aiCrawlers).filter((v) => v === 'blocked').length;
  const allowedBonus = Math.round(((TRACKED_AI_BOTS.length - blockedCount) / TRACKED_AI_BOTS.length) * 20);
  score += allowedBonus;

  return {
    hasLlmsTxt,
    llmsTxtUrl: hasLlmsTxt ? llmsTxtUrl : undefined,
    robotsTxtPresent,
    aiCrawlers,
    readinessScore: Math.min(100, Math.max(0, score)),
  };
}
