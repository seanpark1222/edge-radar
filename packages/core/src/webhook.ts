import type { PricingDiff } from './types.js';
import { isBlockedHost } from './crawler.js';

export interface WebhookResult {
  sent: boolean;
  status?: number;
  error?: string;
}

/**
 * Dispatches structured pricing change alerts to Slack, Discord, or any custom webhook URL.
 */
export async function sendPricingChangeWebhook(
  webhookUrl: string,
  diffs: PricingDiff[],
): Promise<WebhookResult> {
  const changed = diffs.filter((d) => d.hasChanges);
  if (!webhookUrl?.trim() || changed.length === 0) {
    return { sent: false };
  }

  let parsed: URL;
  try {
    parsed = new URL(webhookUrl.trim());
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || isBlockedHost(parsed.hostname)) {
      return { sent: false, error: 'Blocked or invalid webhook URL' };
    }
  } catch {
    return { sent: false, error: 'Malformed webhook URL' };
  }

  const isSlack = parsed.hostname.includes('hooks.slack.com');
  const isDiscord = parsed.hostname.includes('discord.com') || parsed.hostname.includes('discordapp.com');

  const bulletLines = changed
    .map((d) => `• *${d.domain}* [${d.severity.toUpperCase()}]: ${d.changes.map((c) => c.description).join(' | ')}`)
    .join('\n');

  let body: unknown;
  if (isSlack) {
    body = {
      text: `EdgeRadar detected pricing changes on ${changed.length} competitor(s)`,
      blocks: [
        {
          type: 'header',
          text: { type: 'plain_text', text: `EdgeRadar Pricing Alert (${changed.length} change${changed.length > 1 ? 's' : ''})` },
        },
        {
          type: 'section',
          text: { type: 'mrkdwn', text: bulletLines },
        },
      ],
    };
  } else if (isDiscord) {
    body = {
      content: `**EdgeRadar Pricing Alert (${changed.length} competitor${changed.length > 1 ? 's' : ''})**\n${bulletLines.replace(/\*/g, '**')}`,
    };
  } else {
    body = {
      event: 'edgeradar.pricing_changes_detected',
      timestamp: new Date().toISOString(),
      changedCount: changed.length,
      diffs: changed,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(parsed.href, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return { sent: res.ok, status: res.status, error: res.ok ? undefined : `HTTP ${res.status}` };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}
