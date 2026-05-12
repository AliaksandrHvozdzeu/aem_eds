import { OLLAMA_MODEL } from './config.js';

/**
 * Sticky promotional banner injected at the very top of <body>.
 */
export function promoBanner(text) {
  return `
<div id="ai-promo-banner" style="
  position:sticky;top:0;left:0;right:0;z-index:99998;
  background:linear-gradient(90deg,#7c3aed,#4f46e5,#0ea5e9);
  color:#fff;text-align:center;
  padding:8px 16px;
  font:600 13px/1.4 system-ui,sans-serif;
  letter-spacing:.3px;
  box-shadow:0 2px 8px rgba(0,0,0,.25);
">${text}</div>`;
}

/**
 * Floating badge (bottom-right corner) showing all active AI params.
 * Purple when RAG snippets were found, orange otherwise.
 */
export function aiBadge(snippets, params) {
  const { lang, tone, persona, focus } = params;
  const hasRag = snippets.length > 0;

  const labels = [
    hasRag  ? '✨ RAG' : '✨ AI',
    lang    ? `🌐 ${lang.toUpperCase()}` : '',
    tone    ? `🎨 ${tone}`              : '',
    persona ? `👤 ${persona}`           : '',
    focus   ? `🎯 ${focus}`             : '',
    hasRag  ? `📚 ${snippets.length} docs` : '',
  ].filter(Boolean).join(' · ');

  const srcTitle = snippets.map(s => `${s.source} (${s.score.toFixed(1)})`).join(', ')
    || 'no knowledge matched';

  return `
<div id="ai-badge" style="
  position:fixed;bottom:20px;right:20px;z-index:99999;
  background:${hasRag
    ? 'linear-gradient(135deg,#7c3aed,#4f46e5)'
    : 'linear-gradient(135deg,#ff5722,#ff8c00)'};
  color:#fff;padding:10px 18px;border-radius:50px;
  font:700 11px/1 system-ui,sans-serif;letter-spacing:.5px;
  box-shadow:0 6px 24px rgba(124,58,237,.4);cursor:default;
  display:flex;align-items:center;gap:6px;max-width:90vw;flex-wrap:wrap;
" title="Sources: ${srcTitle}">
  ${labels}
  <span style="font-size:10px;opacity:.7;font-weight:400">· ${OLLAMA_MODEL}</span>
</div>`;
}

/**
 * Escape a string for safe use inside an HTML attribute value.
 * Prevents XSS if error messages ever contain user-controlled content.
 */
function escapeAttr(str) {
  return str
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;')
    .replace(/'/g,  '&#39;');
}

/**
 * Red error badge shown when Ollama fails or returns invalid JSON.
 */
export function errorBadge(msg) {
  const safe = escapeAttr(msg.substring(0, 200));
  return `
<div id="ai-badge" style="
  position:fixed;bottom:20px;right:20px;z-index:99999;
  background:#ef4444;color:#fff;padding:10px 18px;border-radius:50px;
  font:700 12px/1 system-ui,sans-serif;
  box-shadow:0 6px 20px rgba(239,68,68,.4);
" title="${safe}">⚠️ AI error — check logs</div>`;
}
