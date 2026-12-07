# EdgeRadar — B2B Competitor Battlecard, Pricing Diff & Tech Stack Signal API

**Turn any list of B2B company domains into structured pricing tiers, automated pricing-change alerts, 70+ tech stack signals, verified public contacts, enterprise trust posture, and Notion-ready Markdown battlecards — in a single ultra-fast run.**

Unlike heavy headless-browser scrapers, **EdgeRadar** runs on pure HTTP + HTML + DNS inspection (`256 MB` RAM, zero proxy required), making it 10× faster and ideal for **n8n**, **Make**, **Clay**, **scheduled daily monitoring**, and **AI Agents (MCP / x402)**.

---

## What EdgeRadar Extracts (4-in-1 Intelligence)

1. **SaaS Pricing Tiers & Automated Change Monitor (Diff)**
   * Auto-discovers `/pricing` and `/plans`, extracts tier names, currencies, monthly/annual prices, Free Plan / Free Trial / Enterprise / Usage-based flags.
   * In `monitor` mode, persists snapshots in a named Key-Value Store (`monitorId`) and flags exact **price increases/decreases (% delta)**, **added/removed tiers**, and **packaging changes** — with optional **Slack / Discord / Webhook alerts**.
2. **70+ B2B Tech Stack & DNS Signals**
   * Detects billing (Stripe, Paddle, Lemon Squeezy, Chargebee), CRM/sales (HubSpot, Salesforce, Chili Piper, Calendly), analytics (GA4, PostHog, Segment, Mixpanel), support (Intercom, Zendesk, Plain), hosting/CDN (Cloudflare, Vercel, AWS), and DNS records (Google Workspace, Microsoft 365, SPF, DMARC).
3. **Public Contacts, Hiring ATS & Enterprise Trust**
   * Role-classified public emails (`sales`, `support`, `security`, `press`), social profiles, ATS hiring providers (Greenhouse, Lever, Ashby, Workable), Trust Centers (Vanta, Drata, SafeBase), SOC 2 / ISO 27001 / GDPR mentions, `security.txt`, and `/llms.txt` AI search readiness score (`0–100`).
4. **Instant Competitive Battlecards (JSON + Markdown)**
   * Compares 2+ domains side by side (entry price range, PLG vs sales-led motion, shared vs unique tech stack, compliance gap) and saves a ready-to-paste `BATTLECARD.md` to the Key-Value Store.

---

## Pay-Per-Event (PPE) Pricing

Unreachable or failed domains are **never charged**. Set a `Max total charge` on any run to cap your spend.

| Event Name | When Charged | Price |
| :--- | :--- | :--- |
| `company-profiled` | Per reachable domain analyzed (`profile` / `battlecard` mode) | **$0.015** ($15 / 1,000 domains) |
| `monitor-check` | Per reachable domain checked in `monitor` mode | **$0.002** ($2 / 1,000 checks) |
| `pricing-change-detected` | Only when an actual price, tier, or model change is detected | **$0.025** / change |
| `battlecard-generated` | Per multi-domain Markdown + JSON battlecard report | **$0.030** / report |

*Free Apify accounts can preview up to 3 domains per run.*

---

## Quick Start Examples

### 1. Competitive Battlecard Comparison (`mode: "battlecard"`)
```json
{
  "domains": ["linear.app", "vercel.com"],
  "mode": "battlecard",
  "includeSubpages": true,
  "includeDns": true
}
```

### 2. Daily Pricing Change Monitor + Slack Alert (`mode: "monitor"`)
```json
{
  "domains": ["linear.app", "notion.so", "posthog.com"],
  "mode": "monitor",
  "monitorId": "core-competitors",
  "onlyOutputChanges": true,
  "webhookUrl": "https://hooks.slack.com/services/YOUR/SLACK/WEBHOOK"
}
```

### 3. Optional BYOK AI Insights (Zero Extra Markup)
Core extraction is 100% deterministic. Pass `byokAiProvider` (`"openai"` or `"gemini"`) + your own `byokAiApiKey` to append AI positioning summaries and 3 grounded sales talking points per company.

---

## Connect to AI Agents (MCP) & n8n

* **Apify MCP Server**: Add EdgeRadar to Claude Desktop, Cursor, or Windsurf via `https://mcp.apify.com/?tools=YOUR_USERNAME/edgeradar-b2b-battlecard-pricing-monitor`.
* **n8n Templates**: Import ready-to-use workflows from `templates/n8n/` in this repository for scheduled Slack pricing alerts and webhook battlecard generation.

---

## Compliance & Ethics

EdgeRadar only reads publicly accessible non-authenticated web pages and public DNS records. It never logs in, never bypasses CAPTCHAs or paywalls, and blocks private/internal network targets.
