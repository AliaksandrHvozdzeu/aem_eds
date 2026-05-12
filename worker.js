/**
 * CycleEdge AI Worker — entry point
 *
 * This file is intentionally thin: it only handles HTTP routing and
 * orchestrates the RAG pipeline. All business logic lives in src/.
 *
 * Module layout:
 *   src/config.js    — shared constants (URLs, model names)
 *   src/bm25.js      — in-memory BM25 keyword search
 *   src/ollama.js    — Ollama HTTP client (text generation)
 *   src/prompt.js    — RAG prompt builder + response parser
 *   src/rewriter.js  — HTMLRewriter: content extraction + DOM rewriting
 *   src/ui.js        — badge, banner, error HTML fragments
 *   scripts/knowledge-data.js — pre-built knowledge index (run: npm run knowledge:build)
 *   scripts/image-sets.js     — image map keyed by focus / persona
 *
 * ┌────────────────────────────────────────────────────────────────────────────┐
 * │ Param            │ Values / Effect                                         │
 * ├────────────────────────────────────────────────────────────────────────────┤
 * │ (none)           │ Transparent proxy                                       │
 * │ ?mode=ai         │ Instant static demo (no Ollama)                         │
 * │ ?ai=true         │ Full RAG + Ollama rewrite                               │
 * │ &lang=XX         │ Translate all text to language XX (e.g. Russian)        │
 * │ &tone=X          │ motivational | professional | poetic | casual           │
 * │ &persona=X       │ pro | amateur | beginner                                │
 * │ &focus=X         │ speed | climbing | endurance | style                    │
 * │ &cta=X           │ Override primary CTA button text                        │
 * └────────────────────────────────────────────────────────────────────────────┘
 */

import { AEM_ORIGIN, TOP_K }                         from './src/config.js';
import { askOllama }                                  from './src/ollama.js';
import { searchKnowledge }                            from './src/bm25.js';
import { buildPrompt, parseRewrites,
         PERSONA_DESCRIPTIONS, FOCUS_DESCRIPTIONS }  from './src/prompt.js';
import { extractContent, applyRewrites }              from './src/rewriter.js';
import { aiBadge, errorBadge, promoBanner }          from './src/ui.js';
import { resolveImageSet }                            from './scripts/image-sets.js';
import KNOWLEDGE                                      from './scripts/knowledge-data.js';

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fetch a page from AEM.
 * Forces Accept-Encoding: identity so HTMLRewriter receives a plain-text stream
 * (it cannot process gzip/brotli compressed responses).
 */
async function fetchFromAem(aemUrl, request) {
  const headers = new Headers(request.headers);
  headers.set('Accept-Encoding', 'identity');
  return fetch(aemUrl, { method: request.method, headers });
}

/**
 * Build the target AEM URL from the incoming worker request:
 *  - Strips all worker-specific query params (ai, mode, lang, …).
 *  - Rewrites root paths to /index.plain.html, which holds the real page
 *    content (/index.html is only a JS redirect shell served by aem up).
 *
 * @param {URL} url - parsed URL of the incoming worker request
 * @returns {string} full AEM URL string ready to pass to fetch()
 */
function buildAemUrl(url) {
  const AI_PARAMS = new Set(['ai', 'mode', 'lang', 'tone', 'persona', 'focus', 'cta']);
  const rawPath   = url.pathname;
  const isRoot    = rawPath === '/' || rawPath === '/index';
  const aemPath   = isRoot ? '/index.plain.html' : rawPath;

  const aemUrl = new URL(`${AEM_ORIGIN}${aemPath}`);
  url.searchParams.forEach((val, key) => {
    if (!AI_PARAMS.has(key)) aemUrl.searchParams.set(key, val);
  });
  return aemUrl.toString();
}

// ─────────────────────────────────────────────────────────────────────────────
// Main fetch handler
// ─────────────────────────────────────────────────────────────────────────────
export default {
  async fetch(request) {
    const url = new URL(request.url);

    // Parse all personalization params
    const mode    = url.searchParams.get('mode')    || '';
    const ai      = url.searchParams.get('ai')      === 'true';
    const lang    = url.searchParams.get('lang')    || '';
    const tone    = url.searchParams.get('tone')    || '';
    const persona = url.searchParams.get('persona') || '';
    const focus   = url.searchParams.get('focus')   || '';
    const cta     = url.searchParams.get('cta')     || '';
    const params  = { lang, tone, persona, focus, cta };

    // Build the AEM URL and fetch the page
    const aemRes = await fetchFromAem(buildAemUrl(url), request);

    const isHtml = (aemRes.headers.get('content-type') || '').includes('text/html');

    // ── Transparent proxy ─────────────────────────────────────────────────────
    if (!isHtml || (!ai && mode !== 'ai')) return aemRes;

    const imageSet = resolveImageSet(params);

    // ── ?mode=ai — instant static demo (no Ollama) ───────────────────────────
    if (mode === 'ai' && !ai) {
      return new HTMLRewriter()
        .on('title', { element(el) { el.setInnerContent('CycleEdge · AI Demo', { html: false }); } })
        .on('h1',    { element(el) { el.setInnerContent('AEM + RAG: Intelligence at the Edge', { html: false }); } })
        .on('body',  {
          element(el) {
            el.prepend(promoBanner('⚡ Static AI Demo — no Ollama required'), { html: true });
            el.append(aiBadge([], { tone: 'static demo' }), { html: true });
          },
        })
        .transform(aemRes);
    }

    // ── ?ai=true — full RAG pipeline ─────────────────────────────────────────

    // Step 1: extract current page content (clones the response)
    const content = await extractContent(aemRes.clone());

    if (!content.h1.trim() && content.h2s.length === 0) {
      const err = `No headings found — check the AEM page has <h1>/<h2>`;
      console.error('[worker]', err);
      return new HTMLRewriter()
        .on('body', { element(el) { el.append(errorBadge(err), { html: true }); } })
        .transform(aemRes);
    }

    // Step 2: BM25 knowledge retrieval
    // Enrich the query with persona/focus descriptions for better snippet matching
    const queryText = [
      content.h1,
      content.p1,
      persona ? PERSONA_DESCRIPTIONS[persona] || persona : '',
      focus   ? FOCUS_DESCRIPTIONS[focus]     || focus   : '',
    ].filter(Boolean).join(' ').substring(0, 500);

    const snippets = searchKnowledge(queryText, KNOWLEDGE, TOP_K);

    console.log(`[worker] Params  : lang=${lang||'-'} tone=${tone||'-'} persona=${persona||'-'} focus=${focus||'-'} cta=${cta||'-'}`);
    console.log(`[worker] Query   : "${queryText.substring(0, 70)}..."`);
    console.log(`[worker] Matches : ${snippets.map(s => `${s.source}(${s.score.toFixed(1)})`).join(', ') || 'none'}`);

    // Step 3: build RAG prompt → ask Ollama for JSON rewrites
    let rewrites;
    try {
      const prompt = buildPrompt(content, snippets, params);
      const raw    = await askOllama(prompt);
      rewrites     = parseRewrites(raw);
      if (!rewrites) throw new Error(`Non-JSON from Ollama: ${raw.substring(0, 200)}`);
      console.log(`[worker] Rewrites: ${Object.keys(rewrites).join(', ')}`);
    } catch (err) {
      console.error('[worker] Ollama error:', err.message);
      return new HTMLRewriter()
        .on('body', { element(el) { el.append(errorBadge(err.message), { html: true }); } })
        .transform(aemRes);
    }

    // Step 4: apply all rewrites (text + images) in one HTMLRewriter pass
    return applyRewrites(aemRes, rewrites, snippets, params, imageSet);
  },
};
