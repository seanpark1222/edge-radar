import type { ByokAiOptions, ByokAiSummary, CompanyProfile } from './types.js';

/**
 * Optional BYOK (Bring Your Own Key) AI enrichment.
 * Zero cost to the Actor creator — only executes when a user explicitly supplies their own OpenAI or Gemini API key.
 */
export async function enrichCompanyWithByokAi(
  profile: CompanyProfile,
  ai: ByokAiOptions,
): Promise<ByokAiSummary | null> {
  if (!ai.apiKey?.trim()) return null;

  const compactContext = {
    domain: profile.domain,
    companyName: profile.companyName,
    description: profile.description,
    pricing: {
      hasFreePlan: profile.pricing.hasFreePlan,
      hasFreeTrial: profile.pricing.hasFreeTrial,
      hasEnterpriseCustom: profile.pricing.hasEnterpriseCustom,
      lowestPaidMonthlyPrice: profile.pricing.lowestPaidMonthlyPrice,
      tiers: profile.pricing.tiers.map((t) => ({ name: t.name, price: t.rawPriceText })),
    },
    techStack: profile.techStack.map((t) => `${t.name} (${t.category})`).slice(0, 20),
    certifications: profile.contacts.trust.certifications,
    hiringAts: profile.contacts.hiring.atsProvider ?? null,
  };

  const prompt = `You are a sharp B2B competitive intelligence analyst. Given this factual public website profile JSON, return ONLY valid JSON with keys:
- "positioningSummary": 1-2 sentence positioning summary
- "icpGuess": likely ideal customer profile (1 short sentence)
- "salesTalkingPoints": array of 3 concise B2B competitive talking points grounded strictly in the provided data.

DATA:
${JSON.stringify(compactContext)}`;

  if (ai.provider === 'openai') {
    const model = ai.model || 'gpt-4o-mini';
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ai.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!res.ok) {
      throw new Error(`OpenAI BYOK request failed (${res.status})`);
    }
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const raw = json.choices?.[0]?.message?.content;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ByokAiSummary>;
    return {
      provider: 'openai',
      model,
      positioningSummary: parsed.positioningSummary ?? '',
      icpGuess: parsed.icpGuess ?? '',
      salesTalkingPoints: Array.isArray(parsed.salesTalkingPoints) ? parsed.salesTalkingPoints.slice(0, 5) : [],
    };
  }

  if (ai.provider === 'gemini') {
    const model = ai.model || 'gemini-2.0-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(ai.apiKey.trim())}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
      }),
    });

    if (!res.ok) {
      throw new Error(`Gemini BYOK request failed (${res.status})`);
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ByokAiSummary>;
    return {
      provider: 'gemini',
      model,
      positioningSummary: parsed.positioningSummary ?? '',
      icpGuess: parsed.icpGuess ?? '',
      salesTalkingPoints: Array.isArray(parsed.salesTalkingPoints) ? parsed.salesTalkingPoints.slice(0, 5) : [],
    };
  }

  return null;
}
