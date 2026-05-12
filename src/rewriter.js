import { promoBanner, aiBadge } from './ui.js';

/**
 * Extract all rewritable content from an AEM page in a single HTMLRewriter pass.
 *
 * Returns: { title, h1, h2s[], p1, p2, ctas[{href, text}] }
 */
export async function extractContent(response) {
  const c = { title: '', h1: '', h2s: [], p1: '', p2: '', ctas: [] };

  let h2idx      = -1;
  let pCount     = 0;
  let pBuf       = '';
  let pBuffering = false;
  let titleBuf   = '';

  const rewriter = new HTMLRewriter()
    .on('title', {
      text(ch) { titleBuf += ch.text; },
    })
    .on('h1', {
      text(ch) { c.h1 += ch.text; },
    })
    .on('h2', {
      element(_) { h2idx++; c.h2s.push(''); },
      text(ch)   { if (h2idx >= 0) c.h2s[h2idx] += ch.text; },
    })
    .on('p', {
      element(_) {
        if (pCount < 2) { pBuffering = true; pBuf = ''; }
      },
      text(ch) {
        if (!pBuffering) return;
        pBuf += ch.text;
        if (pBuf.trim().length > 30) {
          if (pCount === 0) c.p1 = pBuf.trim();
          else              c.p2 = pBuf.trim();
          pCount++;
          pBuffering = false;
        }
      },
    })
    .on('p a', {
      element(el) {
        // Each <a> inside a <p> is a potential CTA — capture up to 2.
        if (c.ctas.length < 2) {
          c.ctas.push({ href: el.getAttribute('href') || '#', text: '' });
        }
      },
      text(ch) {
        // Append text to the last CTA that was opened by the element handler.
        const last = c.ctas[c.ctas.length - 1];
        if (last) last.text += ch.text;
      },
    });

  await rewriter.transform(response).arrayBuffer();

  c.title = titleBuf.trim();
  c.ctas  = c.ctas.filter(a => a.text.trim().length > 0).slice(0, 2);
  return c;
}

/**
 * Apply all rewrites to the AEM response in a single HTMLRewriter pass.
 *
 * Rewrites: title, banner (injected), h1, h2s, p1, p2, CTA buttons, images.
 *
 * @param {Response} response  - original AEM response (not yet consumed)
 * @param {object}   rewrites  - JSON object from Ollama
 * @param {Array}    snippets  - BM25 matches (for the badge)
 * @param {object}   params    - URL params {lang, tone, persona, focus, cta}
 * @param {object}   imageSet  - resolved image set from image-sets.js
 */
export function applyRewrites(response, rewrites, snippets, params, imageSet) {
  let h2Index    = 0;
  let pCount     = 0;
  let ctaIndex   = 0;
  let titleDone  = false;
  let pictureIdx = -1;

  // Pick the image object for a given <picture> position in the DOM.
  // 0 = hero, 1 = secondary, 2-4 = cards.
  function imgFor(idx) {
    if (idx === 0) return imageSet.hero;
    if (idx === 1) return imageSet.secondary;
    return imageSet.cards[idx - 2] ?? null;
  }

  return new HTMLRewriter()
    // ── <title> ───────────────────────────────────────────────────────────────
    .on('title', {
      element(el) {
        if (rewrites.title && !titleDone) {
          el.setInnerContent(rewrites.title, { html: false });
          titleDone = true;
        }
      },
    })
    // ── <body>: inject banner at top, badge at bottom ─────────────────────────
    .on('body', {
      element(el) {
        if (rewrites.banner) el.prepend(promoBanner(rewrites.banner), { html: true });
        el.append(aiBadge(snippets, params), { html: true });
      },
    })
    // ── Headings ──────────────────────────────────────────────────────────────
    .on('h1', {
      element(el) {
        if (rewrites.h1) el.setInnerContent(rewrites.h1, { html: false });
      },
    })
    .on('h2', {
      element(el) {
        const key = `h2_${h2Index++}`;
        if (rewrites[key]) el.setInnerContent(rewrites[key], { html: false });
      },
    })
    // ── Paragraphs ────────────────────────────────────────────────────────────
    .on('p', {
      element(el) {
        if      (pCount === 0 && rewrites.p1) el.setInnerContent(rewrites.p1, { html: false });
        else if (pCount === 1 && rewrites.p2) el.setInnerContent(rewrites.p2, { html: false });
        pCount++;
      },
    })
    // ── CTA anchor text ───────────────────────────────────────────────────────
    .on('p a', {
      element(el) {
        const text = rewrites[`cta_${ctaIndex++}`];
        if (text) el.setInnerContent(text, { html: false });
      },
    })
    // ── Images ────────────────────────────────────────────────────────────────
    .on('picture', {
      element(_) { pictureIdx++; },
    })
    .on('source', {
      element(el) {
        const img = imgFor(pictureIdx);
        if (!img) return;
        const isMobile = (el.getAttribute('media') || '').includes('600')
                      || (el.getAttribute('srcset') || '').includes('800');
        el.setAttribute('srcset', isMobile ? (img.srcMobile ?? img.src) : img.src);
      },
    })
    .on('img', {
      element(el) {
        const img = imgFor(pictureIdx);
        if (!img) return;
        el.setAttribute('src', img.src);
        el.setAttribute('alt', img.alt.replace(/\+/g, ' '));
        if (el.getAttribute('srcset')) el.setAttribute('srcset', '');
      },
    })
    .transform(response);
}
