const form = document.getElementById('analyze-form');
const domainAInput = document.getElementById('domain-a');
const domainBInput = document.getElementById('domain-b');
const runBtn = document.getElementById('run-analysis-btn');
const statusBanner = document.getElementById('status-banner');
const resultsSection = document.getElementById('results-section');
const resultsMeta = document.getElementById('results-meta');
const takeawaysPanel = document.getElementById('takeaways-panel');
const takeawaysList = document.getElementById('takeaways-list');
const profilesGrid = document.getElementById('profiles-grid');
const techDiffPanel = document.getElementById('tech-diff-panel');
const techDiffContent = document.getElementById('tech-diff-content');
const markdownOutput = document.getElementById('markdown-output');
const jsonOutput = document.getElementById('json-output');
const copyMarkdownBtn = document.getElementById('copy-markdown-btn');
const downloadJsonBtn = document.getElementById('download-json-btn');
const copyMcpBtn = document.getElementById('copy-mcp-btn');
const mcpSnippet = document.getElementById('mcp-snippet');
const navApifyCta = document.getElementById('nav-apify-cta');
const bulkApifyCta = document.getElementById('apify-bulk-cta');

const appCfg = window.EDGERADAR_CONFIG || {};
if (appCfg.apifyActorUrl) {
  if (navApifyCta) navApifyCta.href = appCfg.apifyActorUrl;
  if (bulkApifyCta) bulkApifyCta.href = appCfg.apifyActorUrl;
}
if (appCfg.apifyMcpUrl && mcpSnippet) {
  mcpSnippet.textContent = JSON.stringify(
    {
      mcpServers: {
        edgeradar: {
          url: appCfg.apifyMcpUrl,
        },
      },
    },
    null,
    2,
  );
}

let lastResponse = null;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function setStatus(message, type) {
  if (!message) {
    statusBanner.className = 'status-banner hidden';
    statusBanner.textContent = '';
    return;
  }
  statusBanner.className = `status-banner ${type || ''}`;
  statusBanner.textContent = message;
}

function formatPrice(val, currency = 'USD') {
  if (val === null || val === undefined) return 'Custom / N/A';
  if (val === 0) return 'Free';
  const sym = currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '$';
  return `${sym}${val}/mo`;
}

function renderProfileCard(p) {
  if (!p.reachable) {
    return `
      <article class="company-card">
        <div class="company-head">
          <div>
            <h3 class="company-name">${escapeHtml(p.domain)}</h3>
            <span class="muted">Unreachable (${escapeHtml(p.error || 'HTTP error')})</span>
          </div>
          <span class="score-chip">Status ${escapeHtml(p.statusCode)}</span>
        </div>
      </article>
    `;
  }

  const currency = p.pricing?.currencies?.[0] || 'USD';
  const entryPrice = formatPrice(p.pricing?.lowestPaidMonthlyPrice, currency);
  const tiers = p.pricing?.tiers || [];
  const techNames = (p.techStack || []).slice(0, 14);
  const certs = p.contacts?.trust?.certifications || [];
  const emails = (p.contacts?.emails || []).slice(0, 3);

  return `
    <article class="company-card">
      <div class="company-head">
        <div>
          <h3 class="company-name">${escapeHtml(p.companyName)}</h3>
          <a class="company-domain" href="${escapeHtml(p.finalUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.domain)}</a>
        </div>
        <span class="score-chip">AI Ready ${p.aiReadiness?.readinessScore ?? 0}/100</span>
      </div>

      ${p.description ? `<p class="muted" style="margin:0">${escapeHtml(p.description.slice(0, 160))}</p>` : ''}

      <div class="metric-row">
        <div class="metric-cell">
          <span class="metric-label">Entry Paid</span>
          <span class="metric-value">${escapeHtml(entryPrice)}</span>
        </div>
        <div class="metric-cell">
          <span class="metric-label">Free Plan</span>
          <span class="metric-value">${p.pricing?.hasFreePlan ? 'Yes' : 'No'}</span>
        </div>
        <div class="metric-cell">
          <span class="metric-label">DMARC</span>
          <span class="metric-value">${escapeHtml(p.contacts?.trust?.dmarcPolicy || '—')}</span>
        </div>
      </div>

      <div>
        <h4 class="subhead">Detected Pricing Tiers (${tiers.length})</h4>
        ${
          tiers.length > 0
            ? `<div class="tiers-list">${tiers
                .slice(0, 5)
                .map(
                  (t) => `
                <div class="tier-row">
                  <span><strong>${escapeHtml(t.name)}</strong></span>
                  <span class="tier-price">${escapeHtml(
                    t.isCustomContact
                      ? 'Custom / Contact Sales'
                      : t.priceMonthly !== null
                        ? `${formatPrice(t.priceMonthly, t.currency)} (${t.unit})`
                        : t.rawPriceText || 'Listed',
                  )}</span>
                </div>`,
                )
                .join('')}</div>`
            : `<p class="muted" style="margin:0">No explicit tier cards parsed. ${
                p.pricing?.hasEnterpriseCustom ? 'Enterprise / Custom pricing signals detected.' : ''
              }</p>`
        }
      </div>

      <div>
        <h4 class="subhead">Tech Stack (${p.techStack?.length || 0} detected)</h4>
        <div class="tag-list">
          ${
            techNames.length > 0
              ? techNames.map((t) => `<span class="tag">${escapeHtml(t.name)}</span>`).join('')
              : '<span class="muted">None detected</span>'
          }
        </div>
      </div>

      <div>
        <h4 class="subhead">Trust, Hiring &amp; Public Contacts</h4>
        <div class="tag-list">
          ${p.contacts?.trust?.trustProvider ? `<span class="tag tag-accent">Trust: ${escapeHtml(p.contacts.trust.trustProvider)}</span>` : ''}
          ${certs.map((c) => `<span class="tag tag-accent">${escapeHtml(c)}</span>`).join('')}
          ${p.contacts?.hiring?.atsProvider ? `<span class="tag">ATS: ${escapeHtml(p.contacts.hiring.atsProvider)}</span>` : ''}
          ${p.aiReadiness?.hasLlmsTxt ? `<span class="tag tag-accent">/llms.txt</span>` : ''}
          ${emails.map((e) => `<span class="tag">${escapeHtml(e.email)}</span>`).join('')}
        </div>
      </div>
    </article>
  `;
}

function renderResults(data) {
  lastResponse = data;
  const profiles = data.profiles || [];
  const battlecard = data.battlecard;

  resultsMeta.textContent = `Analyzed ${profiles.length} domain(s) in real time using zero-browser HTTP + DNS parsing.`;

  if (battlecard && battlecard.keyTakeaways?.length > 0) {
    takeawaysList.innerHTML = battlecard.keyTakeaways.map((t) => `<li>${escapeHtml(t)}</li>`).join('');
    takeawaysPanel.classList.remove('hidden');
  } else {
    takeawaysPanel.classList.add('hidden');
  }

  profilesGrid.innerHTML = profiles.map(renderProfileCard).join('');

  if (battlecard) {
    const shared = battlecard.sharedTech || [];
    const uniqueEntries = Object.entries(battlecard.uniqueTechByDomain || {});
    techDiffContent.innerHTML = `
      <div>
        <h4 class="subhead">Shared Across Both</h4>
        <div class="tag-list">
          ${shared.length > 0 ? shared.map((s) => `<span class="tag tag-accent">${escapeHtml(s)}</span>`).join('') : '<span class="muted">No shared tools detected</span>'}
        </div>
      </div>
      ${uniqueEntries
        .map(
          ([dom, tools]) => `
        <div>
          <h4 class="subhead">Unique to ${escapeHtml(dom)}</h4>
          <div class="tag-list">
            ${tools.length > 0 ? tools.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('') : '<span class="muted">None</span>'}
          </div>
        </div>`,
        )
        .join('')}
    `;
    techDiffPanel.classList.remove('hidden');
    markdownOutput.textContent = battlecard.markdown;
  } else {
    techDiffPanel.classList.add('hidden');
    markdownOutput.textContent =
      '# Single Domain Profile\n\nEnter two domains above to generate a side-by-side Markdown competitive battlecard.';
  }

  jsonOutput.textContent = JSON.stringify(data, null, 2);
  resultsSection.classList.remove('hidden');
  resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function runAnalysis(domains) {
  runBtn.disabled = true;
  runBtn.textContent = 'Analyzing...';
  setStatus(`Scanning ${domains.join(' vs ')} — fetching pricing pages, tech signatures, and DNS records...`, 'loading');

  try {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domains }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    setStatus('', '');
    renderResults(data);
  } catch (err) {
    setStatus(err instanceof Error ? err.message : 'Failed to analyze domains.', 'error');
  } finally {
    runBtn.disabled = false;
    runBtn.textContent = 'Generate Battlecard';
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const domains = [domainAInput.value.trim(), domainBInput.value.trim()].filter(Boolean);
  if (domains.length === 0) {
    setStatus('Please enter at least one valid domain (e.g., linear.app).', 'error');
    return;
  }
  runAnalysis(domains);
});

document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    domainAInput.value = btn.dataset.a || '';
    domainBInput.value = btn.dataset.b || '';
    runAnalysis([domainAInput.value, domainBInput.value].filter(Boolean));
  });
});

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const isMd = btn.dataset.tab === 'markdown';
    markdownOutput.classList.toggle('hidden', !isMd);
    jsonOutput.classList.toggle('hidden', isMd);
  });
});

copyMarkdownBtn.addEventListener('click', async () => {
  const text = lastResponse?.battlecard?.markdown || markdownOutput.textContent || '';
  if (!text) return;
  await navigator.clipboard.writeText(text);
  copyMarkdownBtn.textContent = 'Copied!';
  setTimeout(() => {
    copyMarkdownBtn.textContent = 'Copy Markdown';
  }, 1600);
});

downloadJsonBtn.addEventListener('click', () => {
  if (!lastResponse) return;
  const blob = new Blob([JSON.stringify(lastResponse, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `edgeradar-battlecard-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

copyMcpBtn.addEventListener('click', async () => {
  await navigator.clipboard.writeText(mcpSnippet.textContent || '');
  copyMcpBtn.textContent = 'Copied MCP Config!';
  setTimeout(() => {
    copyMcpBtn.textContent = 'Copy MCP Config';
  }, 1600);
});
