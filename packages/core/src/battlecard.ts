import type { BattlecardReport, CompanyProfile } from './types.js';

function formatMoney(price: number | null, currency = 'USD'): string {
  if (price === null) return 'Custom / N/A';
  if (price === 0) return 'Free';
  const sym = currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '$';
  return `${sym}${price}/mo`;
}

/**
 * Generates a structured B2B competitive battlecard (JSON + Notion/Slack-ready Markdown)
 * from 2+ analyzed CompanyProfile records with zero LLM spend.
 */
export function generateBattlecard(
  profiles: CompanyProfile[],
  primaryDomain?: string,
): BattlecardReport {
  const generatedAt = new Date().toISOString();
  const reachable = profiles.filter((p) => p.reachable);
  const working = reachable.length > 0 ? reachable : profiles;

  const pricingMatrix = working.map((p) => ({
    domain: p.domain,
    companyName: p.companyName,
    pricingUrl: p.pricing.pricingUrl,
    hasFreePlan: p.pricing.hasFreePlan,
    hasFreeTrial: p.pricing.hasFreeTrial,
    hasEnterpriseCustom: p.pricing.hasEnterpriseCustom,
    lowestPaidMonthlyPrice: p.pricing.lowestPaidMonthlyPrice,
    currency: p.pricing.currencies[0] ?? 'USD',
    tierNames: p.pricing.tiers.map((t) => t.name),
  }));

  // Compute shared vs unique tech stack across companies
  const techCounts = new Map<string, number>();
  const techByDomain = new Map<string, Set<string>>();
  for (const p of working) {
    const names = new Set(p.techStack.map((t) => t.name));
    techByDomain.set(p.domain, names);
    for (const name of names) {
      techCounts.set(name, (techCounts.get(name) ?? 0) + 1);
    }
  }

  const sharedTech = Array.from(techCounts.entries())
    .filter(([, count]) => count >= Math.min(2, working.length) && working.length > 1)
    .map(([name]) => name)
    .sort();

  const uniqueTechByDomain: Record<string, string[]> = {};
  for (const p of working) {
    const set = techByDomain.get(p.domain) ?? new Set();
    uniqueTechByDomain[p.domain] = Array.from(set)
      .filter((name) => (techCounts.get(name) ?? 0) === 1)
      .sort();
  }

  const trustComparison = working.map((p) => ({
    domain: p.domain,
    trustProvider: p.contacts.trust.trustProvider,
    certifications: p.contacts.trust.certifications,
    dmarcPolicy: p.contacts.trust.dmarcPolicy,
    hasSecurityTxt: p.contacts.trust.hasSecurityTxt,
    atsProvider: p.contacts.hiring.atsProvider,
  }));

  const aiReadinessComparison = working.map((p) => ({
    domain: p.domain,
    readinessScore: p.aiReadiness.readinessScore,
    hasLlmsTxt: p.aiReadiness.hasLlmsTxt,
  }));

  // Deterministic competitive takeaways
  const keyTakeaways: string[] = [];
  const priced = pricingMatrix.filter((m) => m.lowestPaidMonthlyPrice !== null);
  if (priced.length >= 2) {
    const sorted = [...priced].sort((a, b) => (a.lowestPaidMonthlyPrice ?? 0) - (b.lowestPaidMonthlyPrice ?? 0));
    const cheapest = sorted[0];
    const highest = sorted[sorted.length - 1];
    keyTakeaways.push(
      `Entry-tier pricing spans from ${cheapest.companyName} (${formatMoney(cheapest.lowestPaidMonthlyPrice, cheapest.currency)}) to ${highest.companyName} (${formatMoney(highest.lowestPaidMonthlyPrice, highest.currency)}).`,
    );
  }

  const freePlanCompanies = pricingMatrix.filter((m) => m.hasFreePlan).map((m) => m.companyName);
  const noFreeCompanies = pricingMatrix.filter((m) => !m.hasFreePlan).map((m) => m.companyName);
  if (freePlanCompanies.length > 0 && noFreeCompanies.length > 0) {
    keyTakeaways.push(
      `PLG / Freemium motion detected on ${freePlanCompanies.join(', ')}, while ${noFreeCompanies.join(', ')} gate access behind paid/sales-led plans.`,
    );
  }

  const certified = trustComparison.filter((t) => t.certifications.length > 0);
  if (certified.length > 0) {
    keyTakeaways.push(
      `Enterprise compliance signals: ${certified.map((c) => `${c.domain} (${c.certifications.join(', ')})`).join('; ')}.`,
    );
  }

  const llmsAdopters = aiReadinessComparison.filter((a) => a.hasLlmsTxt).map((a) => a.domain);
  if (llmsAdopters.length > 0) {
    keyTakeaways.push(`AI search readiness: ${llmsAdopters.join(', ')} already publish /llms.txt for AI agents.`);
  }

  if (sharedTech.length > 0) {
    keyTakeaways.push(`Common stack across competitors: ${sharedTech.slice(0, 6).join(', ')}.`);
  }

  // Render Markdown Battlecard
  const lines: string[] = [
    `# EdgeRadar Competitive Battlecard`,
    ``,
    `> Generated at \`${generatedAt}\` | Domains: ${working.map((p) => `**${p.domain}**`).join(' vs ')}`,
    ``,
    `## 1. Executive Takeaways`,
    ...(keyTakeaways.length > 0
      ? keyTakeaways.map((t) => `- ${t}`)
      : ['- Analyzed public websites, pricing pages, tech stacks, and enterprise trust signals.']),
    ``,
    `## 2. Pricing & Packaging Comparison`,
    `| Company | Entry Paid Price | Free Plan | Free Trial | Enterprise | Detected Tiers |`,
    `| :--- | :--- | :---: | :---: | :---: | :--- |`,
    ...pricingMatrix.map(
      (m) =>
        `| **${m.companyName}** (${m.domain}) | ${formatMoney(m.lowestPaidMonthlyPrice, m.currency)} | ${m.hasFreePlan ? 'Yes' : 'No'} | ${m.hasFreeTrial ? 'Yes' : 'No'} | ${m.hasEnterpriseCustom ? 'Yes' : 'No'} | ${m.tierNames.length > 0 ? m.tierNames.join(', ') : '—'} |`,
    ),
    ``,
    `## 3. Enterprise Trust, Hiring & AI Readiness`,
    `| Domain | Trust Center | Certifications | DMARC | ATS / Hiring | AI Score (/100) | llms.txt |`,
    `| :--- | :--- | :--- | :---: | :--- | :---: | :---: |`,
    ...working.map(
      (p) =>
        `| **${p.domain}** | ${p.contacts.trust.trustProvider ?? (p.contacts.trust.trustCenterUrl ? 'Detected' : '—')} | ${p.contacts.trust.certifications.join(', ') || '—'} | ${p.contacts.trust.dmarcPolicy ?? '—'} | ${p.contacts.hiring.atsProvider ?? (p.contacts.hiring.isHiringVisible ? 'Careers Page' : '—')} | ${p.aiReadiness.readinessScore} | ${p.aiReadiness.hasLlmsTxt ? 'Yes' : 'No'} |`,
    ),
    ``,
    `## 4. Technology Stack Differentiation`,
    `- **Shared Stack**: ${sharedTech.length > 0 ? sharedTech.join(', ') : 'None detected in common'}`,
    ...working.map(
      (p) =>
        `- **Unique to ${p.domain}**: ${uniqueTechByDomain[p.domain]?.length ? uniqueTechByDomain[p.domain].join(', ') : 'None'}`,
    ),
    ``,
    `## 5. Verified Public Contacts`,
    ...working.map((p) => {
      const emails = p.contacts.emails.slice(0, 3).map((e) => `${e.email} (${e.role})`).join(', ');
      const socials = Object.entries(p.contacts.socials)
        .filter(([, v]) => Boolean(v))
        .map(([k, v]) => `[${k}](${v})`)
        .join(' · ');
      return `- **${p.domain}**: ${emails || 'No public email'} ${socials ? `| ${socials}` : ''}`;
    }),
    ``,
    `---`,
    `*Generated by EdgeRadar — B2B Competitor Battlecard & Pricing Signal Engine*`,
  ];

  return {
    recordType: 'battlecard',
    generatedAt,
    primaryDomain,
    domains: working.map((p) => p.domain),
    pricingMatrix,
    sharedTech,
    uniqueTechByDomain,
    trustComparison,
    aiReadinessComparison,
    keyTakeaways,
    markdown: lines.join('\n'),
  };
}
