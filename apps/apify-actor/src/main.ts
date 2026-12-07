import { Actor, log } from 'apify';
import {
  analyzeDomain,
  diffPricingSnapshots,
  enrichCompanyWithByokAi,
  generateBattlecard,
  sendPricingChangeWebhook,
  type ByokAiOptions,
  type CompanyProfile,
  type PricingDiff,
  type PricingSnapshot,
} from '@edgeradar/core';

interface ActorInput {
  domains: string[];
  mode?: 'battlecard' | 'monitor' | 'profile';
  primaryDomain?: string;
  monitorId?: string;
  onlyOutputChanges?: boolean;
  webhookUrl?: string;
  includeSubpages?: boolean;
  includeDns?: boolean;
  concurrency?: number;
  timeoutMs?: number;
  byokAiProvider?: 'none' | 'openai' | 'gemini';
  byokAiApiKey?: string;
  byokAiModel?: string;
}

const FREE_PLAN_DOMAIN_CAP = 3;

function sanitizeStoreKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 120) || 'default';
}

function sanitizeStoreName(monitorId: string): string {
  const clean = monitorId.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `edgeradar-monitor-${clean || 'default'}`;
}

async function safeCharge(eventName: string, count = 1): Promise<{ limitReached: boolean; chargedCount: number }> {
  if (count <= 0) return { limitReached: false, chargedCount: 0 };
  try {
    const res = await Actor.charge({ eventName, count });
    return {
      limitReached: Boolean(res?.eventChargeLimitReached),
      chargedCount: res?.chargedCount ?? count,
    };
  } catch (err) {
    // Graceful fallback when running locally outside Apify PPE environment
    log.debug(`PPE charge skipped for "${eventName}": ${err instanceof Error ? err.message : String(err)}`);
    return { limitReached: false, chargedCount: 0 };
  }
}

await Actor.init();

try {
  const input = (await Actor.getInput<ActorInput>()) ?? { domains: ['linear.app', 'vercel.com'] };
  const mode = input.mode ?? 'battlecard';
  const rawDomains = Array.isArray(input.domains)
    ? input.domains.map((d) => String(d).trim()).filter(Boolean)
    : [];

  if (rawDomains.length === 0) {
    await Actor.fail('Please provide at least one domain in the "domains" input array.');
  }

  // Deduplicate input domains while preserving order
  let domains = Array.from(new Set(rawDomains));

  // Transparent free-user preview cap on Apify cloud
  const isAtHome = process.env.APIFY_IS_AT_HOME === '1';
  const isPaying = process.env.APIFY_USER_IS_PAYING !== '0';
  let freeCapApplied = false;
  if (isAtHome && !isPaying && domains.length > FREE_PLAN_DOMAIN_CAP) {
    log.info(
      `Apify free plan preview caps runs at ${FREE_PLAN_DOMAIN_CAP} domains (requested ${domains.length}). Upgrade to any paid Apify plan for unlimited batch runs.`,
    );
    domains = domains.slice(0, FREE_PLAN_DOMAIN_CAP);
    freeCapApplied = true;
  }

  const concurrency = Math.max(1, Math.min(input.concurrency ?? 5, 15));
  const timeoutMs = Math.max(3000, Math.min(input.timeoutMs ?? 12000, 30000));
  const includeSubpages = input.includeSubpages ?? true;
  const includeDns = input.includeDns ?? true;

  const byokAi: ByokAiOptions | null =
    input.byokAiProvider && input.byokAiProvider !== 'none' && input.byokAiApiKey?.trim()
      ? {
          provider: input.byokAiProvider,
          apiKey: input.byokAiApiKey.trim(),
          model: input.byokAiModel?.trim() || undefined,
        }
      : null;

  const monitorStore =
    mode === 'monitor' ? await Actor.openKeyValueStore(sanitizeStoreName(input.monitorId ?? 'default')) : null;

  log.info(`EdgeRadar starting in "${mode}" mode for ${domains.length} domain(s) (concurrency=${concurrency})`);

  const profiles: CompanyProfile[] = [];
  const allDiffs: PricingDiff[] = [];
  let chargeLimitReached = false;
  let totalChargedProfiles = 0;
  let totalChangedDomains = 0;

  // Process in bounded batches so we can stop cleanly if user's max total charge is reached
  for (let i = 0; i < domains.length; i += concurrency) {
    if (chargeLimitReached) {
      log.warning('User max charge limit reached — stopping remaining domains cleanly.');
      break;
    }

    const batch = domains.slice(i, i + concurrency);
    const batchProfiles = await Promise.all(
      batch.map((d) =>
        analyzeDomain(d, {
          timeoutMs,
          includeSubpages,
          includeDns,
        }),
      ),
    );

    for (const profile of batchProfiles) {
      if (chargeLimitReached) break;

      if (!profile.reachable) {
        log.warning(`Skipping billable charge for unreachable domain "${profile.domain}": ${profile.error}`);
        await Actor.pushData(profile);
        profiles.push(profile);
        continue;
      }

      // Optional BYOK AI enrichment (zero creator cost)
      if (byokAi) {
        try {
          const aiSummary = await enrichCompanyWithByokAi(profile, byokAi);
          if (aiSummary) profile.aiInsights = aiSummary;
        } catch (err) {
          log.warning(`BYOK AI enrichment failed for ${profile.domain}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      // Monitor mode: compare against previous snapshot in persistent Key-Value Store
      let shouldPush = true;
      if (mode === 'monitor' && monitorStore) {
        const snapshotKey = sanitizeStoreKey(profile.domain);
        const prevSnapshot = await monitorStore.getValue<PricingSnapshot>(snapshotKey);
        const diff = diffPricingSnapshots(profile.domain, prevSnapshot, profile.pricing);
        profile.pricingDiff = diff;
        allDiffs.push(diff);

        // Save new snapshot when pricing was detected or no prior baseline existed
        if (profile.pricing.detected || !prevSnapshot) {
          await monitorStore.setValue(snapshotKey, profile.pricing);
        }

        // Charge low-cost monitor-check event
        const checkCharge = await safeCharge('monitor-check', 1);
        if (checkCharge.limitReached) chargeLimitReached = true;

        // Charge pricing-change-detected ONLY when actual pricing changes occurred
        if (diff.hasChanges) {
          totalChangedDomains++;
          const changeCharge = await safeCharge('pricing-change-detected', 1);
          if (changeCharge.limitReached) chargeLimitReached = true;
        }

        if (input.onlyOutputChanges && diff.hasBaseline && !diff.hasChanges) {
          shouldPush = false;
        }
      } else {
        // Profile / Battlecard mode: charge per successfully profiled company
        const profileCharge = await safeCharge('company-profiled', 1);
        totalChargedProfiles++;
        if (profileCharge.limitReached) chargeLimitReached = true;
      }

      profiles.push(profile);
      if (shouldPush) {
        await Actor.pushData(profile);
      }
    }
  }

  // Generate multi-domain Competitive Battlecard if in battlecard mode (or 2+ reachable domains)
  let battlecardGenerated = false;
  let battlecardMarkdown = '';
  const reachableProfiles = profiles.filter((p) => p.reachable);
  if (mode === 'battlecard' && reachableProfiles.length >= 2 && !chargeLimitReached) {
    const battlecard = generateBattlecard(reachableProfiles, input.primaryDomain);
    battlecardMarkdown = battlecard.markdown;
    await Actor.setValue('BATTLECARD.md', battlecard.markdown, { contentType: 'text/markdown; charset=utf-8' });
    await Actor.pushData(battlecard);
    await safeCharge('battlecard-generated', 1);
    battlecardGenerated = true;
    log.info(`Generated competitive battlecard across ${reachableProfiles.length} domains.`);
  }

  // Fire optional Slack / Discord / Custom Webhook if pricing changes were detected
  let webhookStatus: { sent: boolean; status?: number; error?: string } | undefined;
  if (mode === 'monitor' && input.webhookUrl && totalChangedDomains > 0) {
    webhookStatus = await sendPricingChangeWebhook(input.webhookUrl, allDiffs);
    log.info(`Webhook alert dispatch result: ${JSON.stringify(webhookStatus)}`);
  }

  const runSummary = {
    actor: 'EdgeRadar',
    mode,
    requestedDomains: rawDomains.length,
    processedDomains: profiles.length,
    reachableDomains: reachableProfiles.length,
    freeCapApplied,
    chargeLimitReached,
    billedProfiles: totalChargedProfiles,
    pricingChangesDetected: totalChangedDomains,
    battlecardGenerated,
    webhookStatus,
    completedAt: new Date().toISOString(),
  };

  await Actor.setValue('OUTPUT', runSummary);
  log.info(`EdgeRadar run completed: ${JSON.stringify(runSummary)}`);
  if (battlecardMarkdown) {
    log.info('Markdown battlecard saved to Key-Value Store record "BATTLECARD.md".');
  }
} finally {
  await Actor.exit();
}
