# EdgeRadar \$0 비용 런칭 & 자동 수익화 실행 가이드

이 체크리스트를 순서대로 따라 하시면 **월 고정비 \$0**으로 **Apify Store 자동 과금 + 무료 웹 체험기(Vercel) + n8n 자동화 템플릿 유입 플라이휠**을 가동할 수 있습니다.

---

## Step 1. GitHub 저장소 업로드 (5분)

1. GitHub에서 새 저장소 생성 (예: `edge-radar`, Public 권장 — n8n 템플릿과 오픈 신뢰도 확보에 유리).
2. 이 프로젝트 폴더(`/home/antigravity/edge-radar`)를 push합니다:
   ```bash
   git init
   git add .
   git commit -m "Initial release: EdgeRadar B2B Battlecard & Pricing Monitor"
   git branch -M main
   git remote add origin https://github.com/<내_아이디>/edge-radar.git
   git push -u origin main
   ```

---

## Step 2. Apify 계정 생성 & GitHub 원클릭 배포 (10분)

1. [Apify](https://apify.com) 가입 (GitHub 로그인 추천).
2. **Apify Creator Plan 신청** (`Billing` / `Creator Plan`): 첫 6개월간 **\$500 테스트 크레딧**을 무료로 받아 본인 테스트 비용을 \$0으로 유지합니다.
3. 좌측 메뉴 **Actors → Develop new → Link Git repository** 선택:
   * GitHub 저장소 `edge-radar` 선택
   * Branch: `main`
   * 루트 폴더에 `.actor/actor.json`과 `Dockerfile`이 이미 준비되어 있으므로 별도 경로 설정 없이 바로 **Build** 클릭!
4. 빌드 완료 후 **Input** 탭에서 `["linear.app", "vercel.com"]` 기본값으로 테스트 실행 → `Dataset`과 `Key-Value Store > BATTLECARD.md` 결과 확인.

---

## Step 3. Pay-Per-Event (PPE) 수익화 & PayPal 정산 설정 (10분)

1. Actor 관리 화면 → **Publication** 탭에서 **Make Actor public** 및 카테고리 선택:
   * Categories: `Business`, `Lead generation`, `AI`, `Automation`
   * SEO Title: `EdgeRadar — B2B Competitor Battlecard, Pricing Diff & Tech Stack API`
2. **Monetization** 탭 → **Pay per event** 선택:
   * ⚠️ **중요**: 기본으로 들어있는 `apify-default-dataset-item` 이벤트는 **삭제**하세요(커스텀 이벤트와 중복 과금 방지!).
   * `apify-actor-start`는 `$0.00005` 유지(또는 `$0`).
   * 아래 **4개 커스텀 이벤트**를 코드의 이벤트명과 **완벽히 동일하게** 등록합니다:

   | Event name (정확히 입력) | Title | 권장 가격 (USD) |
   | :--- | :--- | :---: |
   | `company-profiled` | Company Profiled (Contacts, Tech, Pricing, Trust) | `$0.015` |
   | `monitor-check` | Pricing Monitor Check (No Change) | `$0.002` |
   | `pricing-change-detected` | Pricing / Tier Change Detected | `$0.025` |
   | `battlecard-generated` | Multi-Domain Battlecard Report (JSON + MD) | `$0.030` |

3. **Settings → Payouts**에서 **PayPal 이메일** 연결 (최소 출금액 \$20 도달 시 자동 월간 정산).

---

## Step 4. 무료 웹 체험기 Vercel 배포 (5분, 비용 \$0)

1. [Vercel](https://vercel.com)에 GitHub 로그인.
2. **Add New Project → `edge-radar` 선택**:
   * **Root Directory**: `apps/web-demo`
   * **Build Command**: `npm run build --workspace=@edgeradar/core && npm run build --workspace=@edgeradar/web-demo`
   * **Environment Variable** 추가:
     * `EDGERADAR_APIFY_URL` = `https://apify.com/<내_Apify_아이디>/edgeradar-b2b-battlecard-pricing-monitor`
3. `apps/web-demo/public/index.html`의 `https://apify.com/store` 링크와 `YOUR_USERNAME`을 본인 Apify Actor URL로 교체 후 commit & push → Vercel이 자동 재배포합니다.

---

## Step 5. Apify 검색 억제 돌파 — 초기 실사용량 & 무료 마케팅 루틴

2026년 11월 Apify 검색 개편 이후, **외부 유입으로 초기 실사용량만 만들면 스토어 검색 상단에 자동 노출**됩니다.

1. **n8n 공식 템플릿 제출** (`templates/n8n/*.json` 파일에서 `YOUR_APIFY_USERNAME`을 본인 아이디로 바꾼 뒤 [creators.n8n.io](https://creators.n8n.io)에 무료 등록).
2. **커뮤니티 무료 공유 (도구 홍보 X, 무료 웹 체험기 공유 O)**:
   * `r/SaaS`, `r/b2bmarketing`, `r/n8n`, `r/GrowthHacking`, Hacker News (`Show HN`), IndieHackers에 *"2개 SaaS 도메인 넣으면 10초 만에 가격·기술스택·배틀카드 Markdown 뽑아주는 무료 툴 만들었습니다"* 포스트 작성 + 웹 체험기 URL 공유.
3. **MCP 디렉토리 등록**: `mcp.so`, `smithery.ai`, `glama.ai` 등에 Apify MCP URL 등록 → AI 에이전트 트래픽 자동 유입!
