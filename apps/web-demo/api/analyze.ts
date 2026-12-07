import type { IncomingMessage, ServerResponse } from 'node:http';
import { analyzeDomains, generateBattlecard } from '@edgeradar/core';

const MAX_FREE_DOMAINS = 2;
const rateBucket = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = rateBucket.get(ip);
  if (!entry || now > entry.resetAt) {
    rateBucket.set(ip, { count: 1, resetAt: now + 60 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 25) return false;
  entry.count += 1;
  return true;
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const existingBody = (req as IncomingMessage & { body?: unknown }).body;
  if (existingBody && typeof existingBody === 'object') {
    return existingBody as Record<string, unknown>;
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 32_768) throw new Error('Payload too large');
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf-8').trim();
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method not allowed. Use POST.' }));
    return;
  }

  const forwarded = req.headers['x-forwarded-for'];
  const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0]) || req.socket.remoteAddress || 'unknown';
  if (!checkRateLimit(ip)) {
    res.statusCode = 429;
    res.end(
      JSON.stringify({
        error: 'Free demo rate limit reached. Run unlimited domains on Apify Store with Pay-Per-Event pricing.',
      }),
    );
    return;
  }

  try {
    const body = await readJsonBody(req);
    const rawDomains = Array.isArray(body.domains)
      ? body.domains.map((d) => String(d).trim()).filter(Boolean)
      : [];

    if (rawDomains.length === 0) {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: 'Provide 1 or 2 domains in "domains".' }));
      return;
    }

    const uniqueDomains = Array.from(new Set(rawDomains)).slice(0, MAX_FREE_DOMAINS);
    const truncated = rawDomains.length > MAX_FREE_DOMAINS;

    const profiles = await analyzeDomains(uniqueDomains, {
      concurrency: 2,
      timeoutMs: 10_000,
      includeSubpages: true,
      includeDns: true,
    });

    const reachable = profiles.filter((p) => p.reachable);
    const battlecard = reachable.length >= 2 ? generateBattlecard(reachable, uniqueDomains[0]) : null;

    res.statusCode = 200;
    res.end(
      JSON.stringify({
        profiles,
        battlecard,
        truncated,
        freeDemoCap: MAX_FREE_DOMAINS,
        apifyActorUrl:
          process.env.EDGERADAR_APIFY_URL ||
          'https://apify.com/store?search=edgeradar',
      }),
    );
  } catch (err) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Analysis failed' }));
  }
}
