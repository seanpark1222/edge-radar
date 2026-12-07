import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeDomain,
  isPrivateIp,
  parseAiReadiness,
  extractContactSignals,
  detectTechStack,
  extractPricingSnapshot,
  diffPricingSnapshots,
  generateBattlecard,
} from '../src/index.js';
import type { CompanyProfile, FetchedPage } from '../src/types.js';

test('normalizeDomain normalizes valid URLs and rejects SSRF targets', () => {
  assert.deepEqual(normalizeDomain('linear.app'), { domain: 'linear.app', url: 'https://linear.app' });
  assert.deepEqual(normalizeDomain('https://www.Stripe.com/pricing'), {
    domain: 'stripe.com',
    url: 'https://www.stripe.com',
  });

  assert.throws(() => normalizeDomain('http://127.0.0.1:8080'), /Blocked or invalid/);
  assert.throws(() => normalizeDomain('http://169.254.169.254/latest/meta-data'), /Blocked or invalid/);
  assert.throws(() => normalizeDomain('localhost'), /Blocked or invalid/);
  assert.equal(isPrivateIp('10.0.0.1'), true);
  assert.equal(isPrivateIp('192.168.1.5'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);
});

test('extractPricingSnapshot parses SaaS tiers, currencies, and model flags', () => {
  const sampleHtml = `
    <html><body><main>
      <h1>Simple, transparent pricing — save 20% billed annually</h1>
      <p>Start with a 14-day free trial.</p>
      <div class="pricing-grid">
        <div class="card">
          <h3>Free</h3>
          <p>$0 / month</p>
          <ul><li>Up to 3 projects</li><li>Community support</li></ul>
        </div>
        <div class="card">
          <h3>Pro</h3>
          <p>$29 / user / month</p>
          <ul><li>Unlimited projects</li><li>SSO &amp; audit logs</li></ul>
        </div>
        <div class="card">
          <h3>Enterprise</h3>
          <p>Custom pricing — Contact Sales</p>
          <ul><li>Dedicated SLA</li><li>SOC 2 Type II report</li></ul>
        </div>
      </div>
    </main></body></html>
  `;

  const snap = extractPricingSnapshot(sampleHtml, 'https://acme.io/pricing');
  assert.equal(snap.detected, true);
  assert.equal(snap.hasFreePlan, true);
  assert.equal(snap.hasFreeTrial, true);
  assert.equal(snap.hasEnterpriseCustom, true);
  assert.equal(snap.hasAnnualDiscount, true);
  assert.equal(snap.lowestPaidMonthlyPrice, 29);
  assert.equal(snap.tiers.length, 3);

  const pro = snap.tiers.find((t) => t.name === 'Pro');
  assert.ok(pro);
  assert.equal(pro.priceMonthly, 29);
  assert.equal(pro.unit, '/user/month');
  assert.equal(pro.highlights.length, 2);
});

test('diffPricingSnapshots detects price increases, tier removals, and additions', () => {
  const htmlV1 = `
    <main>
      <div><h3>Starter</h3><p>$19 / month</p></div>
      <div><h3>Pro</h3><p>$49 / month</p></div>
    </main>
  `;
  const htmlV2 = `
    <main>
      <div><h3>Pro</h3><p>$59 / month</p></div>
      <div><h3>Enterprise</h3><p>Contact Sales</p></div>
    </main>
  `;

  const prev = extractPricingSnapshot(htmlV1, 'https://acme.io/pricing');
  const curr = extractPricingSnapshot(htmlV2, 'https://acme.io/pricing');
  const diff = diffPricingSnapshots('acme.io', prev, curr);

  assert.equal(diff.hasBaseline, true);
  assert.equal(diff.hasChanges, true);
  assert.equal(diff.severity, 'high');
  assert.ok(diff.changes.some((c) => c.type === 'price_increase' && c.tierName === 'Pro' && c.deltaPercent === 20.4));
  assert.ok(diff.changes.some((c) => c.type === 'tier_removed' && c.tierName === 'Starter'));
  assert.ok(diff.changes.some((c) => c.type === 'tier_added' && c.tierName === 'Enterprise'));

  const noDiff = diffPricingSnapshots('acme.io', curr, curr);
  assert.equal(noDiff.hasChanges, false);
  assert.equal(noDiff.severity, 'none');
});

test('detectTechStack & extractContactSignals extract B2B stack, DNS, ATS, and Trust Center', () => {
  const page: FetchedPage = {
    url: 'https://acme.io',
    finalUrl: 'https://acme.io/',
    status: 200,
    ok: true,
    headers: { 'cf-ray': 'abc123-SJC', 'x-vercel-id': 'sfo1::xyz' },
    html: `
      <html>
        <head>
          <script src="https://js.stripe.com/v3/"></script>
          <script src="https://js.hs-scripts.com/12345.js"></script>
          <script src="https://widget.intercom.io/widget/abc"></script>
          <script src="/_next/static/chunks/main.js"></script>
        </head>
        <body>
          <p>We are SOC 2 Type II and GDPR compliant.</p>
          <a href="mailto:sales@acme.io">Sales</a>
          <a href="mailto:support@acme.io">Support</a>
          <a href="https://linkedin.com/company/acme">LinkedIn</a>
          <a href="https://boards.greenhouse.io/acme">Careers</a>
          <a href="https://trust.vanta.com/acme">Trust Center</a>
        </body>
      </html>
    `,
  };

  const { items } = detectTechStack([page], {
    mxHosts: ['aspmx.l.google.com'],
    txtRecords: ['v=spf1 include:_spf.google.com ~all', 'stripe-verification=abc'],
    dmarcPolicy: 'reject',
    hasSpf: true,
  });

  const names = items.map((i) => i.name);
  assert.ok(names.includes('Stripe'));
  assert.ok(names.includes('HubSpot'));
  assert.ok(names.includes('Intercom'));
  assert.ok(names.includes('Cloudflare'));
  assert.ok(names.includes('Vercel'));
  assert.ok(names.includes('Next.js'));
  assert.ok(names.includes('Google Workspace'));

  const contacts = extractContactSignals([page], { careers: 'https://boards.greenhouse.io/acme' }, {
    hasSecurityTxt: true,
    dmarcPolicy: 'reject',
    hasSpf: true,
  });

  assert.equal(contacts.emails.length, 2);
  assert.equal(contacts.emails[0].role, 'sales');
  assert.equal(contacts.hiring.atsProvider, 'Greenhouse');
  assert.equal(contacts.trust.trustProvider, 'Vanta');
  assert.ok(contacts.trust.certifications.includes('SOC 2 Type II'));
  assert.ok(contacts.trust.certifications.includes('GDPR'));
});

test('parseAiReadiness scores llms.txt and crawler rules accurately', () => {
  const robots = `
    User-agent: *
    Allow: /
    User-agent: GPTBot
    Disallow: /
  `;
  const ai = parseAiReadiness(robots, true, 'https://acme.io/llms.txt', true);
  assert.equal(ai.hasLlmsTxt, true);
  assert.equal(ai.aiCrawlers.GPTBot, 'blocked');
  assert.equal(ai.aiCrawlers.ClaudeBot, 'allowed');
  assert.ok(ai.readinessScore >= 85);
});

test('generateBattlecard produces markdown comparison table and takeaways', () => {
  const makeProfile = (domain: string, price: number, tech: string[], hasFree: boolean): CompanyProfile => ({
    recordType: 'company_profile',
    domain,
    finalUrl: `https://${domain}`,
    companyName: domain.split('.')[0],
    title: domain,
    description: 'B2B SaaS',
    statusCode: 200,
    reachable: true,
    analyzedAt: new Date().toISOString(),
    durationMs: 500,
    contacts: {
      emails: [{ email: `sales@${domain}`, role: 'sales', sourceUrl: `https://${domain}` }],
      phones: [],
      socials: {},
      keyPages: {},
      hiring: { isHiringVisible: true, atsProvider: 'Ashby' },
      trust: { hasSecurityTxt: true, certifications: ['SOC 2 Type II'], dmarcPolicy: 'reject', hasSpf: true },
    },
    techStack: tech.map((name) => ({ name, category: 'Payments & Billing', confidence: 'high', evidence: 'test' })),
    techStackSummary: { 'Payments & Billing': tech },
    pricing: extractPricingSnapshot(`<main><div><h3>Pro</h3><p>$${price}/mo</p></div>${hasFree ? '<div><h3>Free</h3><p>$0/mo</p></div>' : ''}</main>`),
    aiReadiness: parseAiReadiness('User-agent: *\nAllow: /', hasFree),
  });

  const report = generateBattlecard([
    makeProfile('alpha.io', 15, ['Stripe', 'Vercel'], true),
    makeProfile('beta.io', 49, ['Stripe', 'HubSpot'], false),
  ]);

  assert.equal(report.domains.length, 2);
  assert.deepEqual(report.sharedTech, ['Stripe']);
  assert.deepEqual(report.uniqueTechByDomain['alpha.io'], ['Vercel']);
  assert.deepEqual(report.uniqueTechByDomain['beta.io'], ['HubSpot']);
  assert.ok(report.markdown.includes('# EdgeRadar Competitive Battlecard'));
  assert.ok(report.markdown.includes('$15/mo'));
  assert.ok(report.markdown.includes('$49/mo'));
});

test('regression: discoverKeyPages prioritizes /pricing over /billing/subscriptions', async () => {
  const { discoverKeyPages } = await import('../src/index.js');
  const html = `
    <nav>
      <a href="/billing/subscriptions">Subscriptions</a>
      <a href="/pricing">Pricing</a>
    </nav>
  `;
  const pages = discoverKeyPages(html, 'https://www.paddle.com/');
  assert.equal(pages.pricing, 'https://www.paddle.com/pricing');
});

test('regression: monthly price billed yearly is NOT divided by 12', () => {
  const html = `
    <main>
      <div><h3>Starter</h3><p>$9 / month billed yearly</p></div>
      <div><h3>Growth</h3><p>$19 / month (billed annually)</p></div>
    </main>
  `;
  const snap = extractPricingSnapshot(html, 'https://plausible.io/');
  const starter = snap.tiers.find((t) => t.name === 'Starter');
  const growth = snap.tiers.find((t) => t.name === 'Growth');
  assert.equal(starter?.priceMonthly, 9);
  assert.equal(growth?.priceMonthly, 19);
  assert.equal(snap.lowestPaidMonthlyPrice, 9);
});

test('regression: customer mention of supabase.co does not trigger false positive tech detection', () => {
  const page: FetchedPage = {
    url: 'https://stripe.com',
    finalUrl: 'https://stripe.com/',
    status: 200,
    ok: true,
    headers: {},
    html: '<html><body><a href="https://supabase.co">Customer story: Supabase uses Stripe</a></body></html>',
  };
  const { items } = detectTechStack([page]);
  assert.equal(items.some((i) => i.name === 'Supabase'), false);
});

