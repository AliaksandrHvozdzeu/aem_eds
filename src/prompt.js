/**
 * RAG prompt builder.
 *
 * Constructs a structured LLM prompt from:
 *  - current page content (extracted by rewriter.js)
 *  - top-K knowledge snippets (retrieved by bm25.js)
 *  - personalization parameters (lang, tone, persona, focus, cta)
 */

export const PERSONA_DESCRIPTIONS = {
  pro:      'elite competitive cyclists — use technical jargon freely, reference watts/kg, racing strategy, pro-level specs',
  amateur:  'enthusiastic club riders — balance technical details with accessible language, emphasise community and progression',
  beginner: 'people new to road cycling — avoid jargon, focus on excitement, simplicity, and a welcoming tone',
};

export const FOCUS_DESCRIPTIONS = {
  speed:     'aerodynamics, top-end performance, sprint power, low CdA, and marginal gains',
  climbing:  'lightweight frames, VAM, steep gradients, mountain passes, and watts/kg ratio',
  endurance: 'long-distance comfort, all-day energy management, Gran Fondo events, and reliability',
  style:     'aesthetics, premium finish, colour options, and how the bike looks and feels',
};

/**
 * Build the full RAG prompt string to send to Ollama.
 */
export function buildPrompt(content, snippets, params) {
  const { lang, tone, persona, focus, cta } = params;

  const toneClause    = tone    ? `Use a ${tone} tone throughout.`
                                : 'Use an exciting, energetic, premium cycling brand tone.';
  const langClause    = lang    ? `Write ALL values in ${lang} language.`
                                : 'Write in English.';
  const personaClause = persona ? `Target audience: ${PERSONA_DESCRIPTIONS[persona] || persona}.` : null;
  const focusClause   = focus   ? `Content angle: emphasise ${FOCUS_DESCRIPTIONS[focus] || focus}.` : null;
  const ctaClause     = cta     ? `The primary CTA button MUST say exactly: "${cta}" (translate if lang is set).` : null;

  // Join only non-empty instruction lines — avoids blank lines in the prompt
  const instructions = [toneClause, langClause, personaClause, focusClause, ctaClause]
    .filter(Boolean)
    .join('\n');

  const h2Inputs  = content.h2s.slice(0, 5)
    .map((t, i) => `  "h2_${i}": ${JSON.stringify(t.trim())}`)
    .join(',\n');
  const h2Outputs = content.h2s.slice(0, 5)
    .map((_t, i) => `  "h2_${i}": "..."`)
    .join(',\n');

  const ctaInputs  = content.ctas
    .map((a, i) => `  "cta_${i}": ${JSON.stringify(a.text.trim())}`)
    .join(',\n');
  const ctaOutputs = content.ctas
    .map((_a, i) => `  "cta_${i}": "..."`)
    .join(',\n');

  const knowledgeBlock = snippets.length > 0
    ? snippets.map((s, i) => `[${i + 1}] (${s.source})\n${s.text}`).join('\n\n')
    : '(no knowledge matched — use general CycleEdge brand expertise)';

  return `You are the lead copywriter for CycleEdge, a premium professional road cycling brand.
${instructions}

## VERIFIED KNOWLEDGE BASE
Use these official CycleEdge facts. Reference specific technologies, model names,
carbon grades, and routes where relevant. Do NOT invent specifications.

${knowledgeBlock}

## REWRITE TASK
Rewrite the page copy below. Also generate:
- "title": compelling browser tab title (≤ 60 chars)
- "banner": one-line promo strip for the page top (≤ 80 chars, include an emoji)

Return ONLY a single valid JSON object — no markdown fences, no explanation.

## CURRENT PAGE CONTENT
{
  "title": ${JSON.stringify(content.title)},
  "h1":    ${JSON.stringify(content.h1.trim())},
${h2Inputs},
  "p1":    ${JSON.stringify(content.p1.trim().substring(0, 300))},
  "p2":    ${JSON.stringify(content.p2.trim().substring(0, 300))}${ctaInputs ? `,\n${ctaInputs}` : ''}
}

## EXPECTED OUTPUT (all keys required):
{
  "title":  "...",
  "h1":     "...",
${h2Outputs},
  "p1":     "...",
  "p2":     "...",
  "banner": "..."${ctaOutputs ? `,\n${ctaOutputs}` : ''}
}`;
}

/**
 * Parse Ollama's JSON response. Returns null if parsing fails.
 */
export function parseRewrites(raw) {
  try {
    const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '');
    const match   = cleaned.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]);
  } catch (_) { /* fall through */ }
  return null;
}
