# EdgeRadar Launch & Free Distribution Kit (Copy-Paste Ready)

> 배포 직후 **마케팅 비용 \$0**으로 초기 실사용량과 첫 \$1 매출을 만들기 위한 영문 등록·홍보 문구 모음입니다.
> 모든 링크가 실제 배포 주소(`https://edge-radar-ten.vercel.app`, `https://apify.com/seanpark1222/edgeradar-b2b-battlecard-pricing-monitor`)로 채워져 있어 그대로 복사·붙여넣기 하시면 됩니다.

---

## 1. Apify Store SEO 등록 세팅

* **Title**: `EdgeRadar — B2B Battlecard, Pricing Diff & Tech Stack API`
* **Icon**: 저장소 내 `assets/edgeradar-icon.jpg` 업로드
* **Categories**: `Business`, `Lead generation`, `AI`
* **Short Description (SEO 최적화)**:
  > Extract SaaS pricing tiers, automated price-change diffs, 70+ B2B tech stack & DNS signals, verified public contacts, Trust Centers, and Notion-ready Markdown battlecards from any domain list. Zero-proxy, 256MB lightweight, MCP & n8n ready.

---

## 2. n8n Creators 무료 템플릿 제출 문구 (`creators.n8n.io`)

* **Template 1 Title**: `Daily SaaS Competitor Pricing Change Monitor with Slack Alerts`
* **Description**:
  > Automatically monitor competitor `/pricing` pages every morning and send a Slack alert **only when prices, tiers, or packaging actually change** (with exact `%` delta).
  >
  > **How it works**
  > 1. Daily schedule trigger runs at 9 AM.
  > 2. Calls the EdgeRadar Apify Actor in `monitor` mode (persists previous snapshots automatically per `monitorId`).
  > 3. Filters out unchanged domains so your team gets zero alert fatigue.
  > 4. Sends a formatted Slack alert detailing price increases/decreases and added/removed tiers.
  >
  > **Setup**: Add your Apify API token in HTTP Header Auth (`Authorization: Bearer <TOKEN>`) and paste your Slack Incoming Webhook URL.

---

## 3. Hacker News (`Show HN`) 포스트

* **Title**: `Show HN: EdgeRadar – Turn any two SaaS domains into a live competitive battlecard`
* **Body**:
  > Hi HN,
  >
  > I built a lightweight B2B competitive intelligence tool called EdgeRadar that analyzes any two SaaS domains in ~3 seconds using pure HTTP + HTML + DNS (no Playwright/browser overhead, no LLM required by default).
  >
  > Free live preview (2 domains, no signup): https://edge-radar-ten.vercel.app
  >
  > What it extracts:
  > - Structured SaaS pricing tiers, entry price, free plan / trial / enterprise signals
  > - 70+ B2B tech stack signals (billing, CRM, analytics, CDN, plus live DNS MX/SPF/DMARC)
  > - Public role-based contacts, ATS hiring providers (Greenhouse/Lever/Ashby), Trust Centers (Vanta/Drata), and `/llms.txt` AI readiness score
  > - A copy-ready Markdown battlecard for Notion/Slack
  >
  > For scheduled daily pricing-change diff alerts (with Slack/Discord webhooks) or bulk 1,000+ domain runs, I also packaged it as a pay-per-event Apify Actor + n8n template: https://apify.com/seanpark1222/edgeradar-b2b-battlecard-pricing-monitor
  >
  > Would love feedback on edge cases where SaaS pricing pages are tricky to parse!

---

## 4. Reddit (`r/SaaS` & `r/b2bmarketing` & `r/n8n`) 포스트

### A. `r/SaaS` / `r/b2bmarketing`
* **Title**: `I built a free tool that turns any two SaaS domains into a Notion-ready competitive battlecard in 3 seconds`
* **Body**:
  > Whenever we needed a quick competitor battlecard (pricing tiers, free vs paid motion, tech stack, SOC 2/DMARC posture, `/llms.txt` readiness), I was opening 10 tabs per competitor and copying into Notion manually.
  >
  > So I built **EdgeRadar** — drop in two domains (like `linear.app` vs `vercel.com` or your SaaS vs a rival) and it generates a structured comparison + copy-ready Markdown battlecard in ~3 seconds, completely free (no login): https://edge-radar-ten.vercel.app
  >
  > If you also want daily automated Slack alerts when a competitor changes their pricing page, there's an n8n workflow template included at the bottom of the page. Happy to hear what signals would make this more useful for your sales/PMM workflow!

### B. `r/n8n`
* **Title**: `[Free Template] Monitor competitor SaaS pricing pages daily and ping Slack only when prices actually change`
* **Body**:
  > Sharing two free n8n workflow JSON templates I put together for competitive intelligence:
  > 1. **Daily Pricing Diff → Slack Alert**: Checks your competitor list every morning, compares against the previous snapshot, and only fires Slack when a price increases/decreases or a tier is added/removed (zero noise).
  > 2. **Webhook → Instant Battlecard Markdown**: Pass 2+ domains via webhook and get back a Notion-ready battlecard (pricing + 70+ tech stack + trust/ATS signals).
  >
  > You can test the live engine free (no signup) and download both n8n JSONs here: https://edge-radar-ten.vercel.app

---

## 5. MCP 디렉토리 등록 (`mcp.so`, `smithery.ai`, `glama.ai`)

* **Name**: `EdgeRadar B2B Competitor & Pricing Monitor MCP`
* **Endpoint**: `https://mcp.apify.com/?tools=seanpark1222/edgeradar-b2b-battlecard-pricing-monitor`
* **Capabilities**: Give Claude/Cursor/AI agents real-time access to competitor SaaS pricing tiers, historical pricing diffs, B2B tech stacks, DMARC/Trust Centers, and Markdown battlecard generation.
