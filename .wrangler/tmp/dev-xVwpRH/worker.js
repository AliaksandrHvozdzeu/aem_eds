var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/config.js
var OLLAMA_URL = "http://localhost:11434";
var OLLAMA_MODEL = "mistral";
var AEM_ORIGIN = "http://localhost:3000";
var TOP_K = 4;

// src/ollama.js
async function askOllama(prompt, timeoutMs = 12e4) {
  const controller = new AbortController();
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(`${OLLAMA_URL}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: OLLAMA_MODEL, prompt, stream: false }),
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`Ollama responded ${res.status} ${res.statusText}`);
    }
    const data = await res.json();
    return data.response.trim();
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error(`Ollama request timed out after ${timeoutMs / 1e3} s`);
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
__name(askOllama, "askOllama");

// src/bm25.js
var K1 = 1.5;
var B = 0.75;
function tokenize(text) {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((t) => t.length > 2);
}
__name(tokenize, "tokenize");
function termFreqMap(tokens) {
  const tf = {};
  for (const t of tokens) tf[t] = (tf[t] || 0) + 1;
  return tf;
}
__name(termFreqMap, "termFreqMap");
function scoreChunk(queryTokens, chunkText, avgDocLen) {
  const docTokens = tokenize(chunkText);
  const docLen = docTokens.length;
  const tf = termFreqMap(docTokens);
  let score = 0;
  for (const qt of queryTokens) {
    const f = tf[qt] || 0;
    if (f === 0) continue;
    score += f * (K1 + 1) / (f + K1 * (1 - B + B * (docLen / avgDocLen)));
  }
  return score;
}
__name(scoreChunk, "scoreChunk");
function searchKnowledge(queryText, knowledge, topK = 4) {
  const queryTokens = tokenize(queryText);
  if (queryTokens.length === 0 || knowledge.length === 0) return [];
  const avgDocLen = knowledge.reduce((s, c) => s + tokenize(c.text).length, 0) / knowledge.length;
  return knowledge.map((chunk) => ({ ...chunk, score: scoreChunk(queryTokens, chunk.text, avgDocLen) })).filter((c) => c.score > 0).sort((a, b) => b.score - a.score).slice(0, topK);
}
__name(searchKnowledge, "searchKnowledge");

// src/prompt.js
var PERSONA_DESCRIPTIONS = {
  pro: "elite competitive cyclists \u2014 use technical jargon freely, reference watts/kg, racing strategy, pro-level specs",
  amateur: "enthusiastic club riders \u2014 balance technical details with accessible language, emphasise community and progression",
  beginner: "people new to road cycling \u2014 avoid jargon, focus on excitement, simplicity, and a welcoming tone"
};
var FOCUS_DESCRIPTIONS = {
  speed: "aerodynamics, top-end performance, sprint power, low CdA, and marginal gains",
  climbing: "lightweight frames, VAM, steep gradients, mountain passes, and watts/kg ratio",
  endurance: "long-distance comfort, all-day energy management, Gran Fondo events, and reliability",
  style: "aesthetics, premium finish, colour options, and how the bike looks and feels"
};
function buildPrompt(content, snippets, params) {
  const { lang, tone, persona, focus, cta } = params;
  const toneClause = tone ? `Use a ${tone} tone throughout.` : "Use an exciting, energetic, premium cycling brand tone.";
  const langClause = lang ? `Write ALL values in ${lang} language.` : "Write in English.";
  const personaClause = persona ? `Target audience: ${PERSONA_DESCRIPTIONS[persona] || persona}.` : null;
  const focusClause = focus ? `Content angle: emphasise ${FOCUS_DESCRIPTIONS[focus] || focus}.` : null;
  const ctaClause = cta ? `The primary CTA button MUST say exactly: "${cta}" (translate if lang is set).` : null;
  const instructions = [toneClause, langClause, personaClause, focusClause, ctaClause].filter(Boolean).join("\n");
  const h2Inputs = content.h2s.slice(0, 5).map((t, i) => `  "h2_${i}": ${JSON.stringify(t.trim())}`).join(",\n");
  const h2Outputs = content.h2s.slice(0, 5).map((_t, i) => `  "h2_${i}": "..."`).join(",\n");
  const ctaInputs = content.ctas.map((a, i) => `  "cta_${i}": ${JSON.stringify(a.text.trim())}`).join(",\n");
  const ctaOutputs = content.ctas.map((_a, i) => `  "cta_${i}": "..."`).join(",\n");
  const knowledgeBlock = snippets.length > 0 ? snippets.map((s, i) => `[${i + 1}] (${s.source})
${s.text}`).join("\n\n") : "(no knowledge matched \u2014 use general CycleEdge brand expertise)";
  return `You are the lead copywriter for CycleEdge, a premium professional road cycling brand.
${instructions}

## VERIFIED KNOWLEDGE BASE
Use these official CycleEdge facts. Reference specific technologies, model names,
carbon grades, and routes where relevant. Do NOT invent specifications.

${knowledgeBlock}

## REWRITE TASK
Rewrite the page copy below. Also generate:
- "title": compelling browser tab title (\u2264 60 chars)
- "banner": one-line promo strip for the page top (\u2264 80 chars, include an emoji)

Return ONLY a single valid JSON object \u2014 no markdown fences, no explanation.

## CURRENT PAGE CONTENT
{
  "title": ${JSON.stringify(content.title)},
  "h1":    ${JSON.stringify(content.h1.trim())},
${h2Inputs},
  "p1":    ${JSON.stringify(content.p1.trim().substring(0, 300))},
  "p2":    ${JSON.stringify(content.p2.trim().substring(0, 300))}${ctaInputs ? `,
${ctaInputs}` : ""}
}

## EXPECTED OUTPUT (all keys required):
{
  "title":  "...",
  "h1":     "...",
${h2Outputs},
  "p1":     "...",
  "p2":     "...",
  "banner": "..."${ctaOutputs ? `,
${ctaOutputs}` : ""}
}`;
}
__name(buildPrompt, "buildPrompt");
function parseRewrites(raw) {
  try {
    const cleaned = raw.replace(/```json\s*/gi, "").replace(/```\s*/g, "");
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]);
  } catch (_) {
  }
  return null;
}
__name(parseRewrites, "parseRewrites");

// src/ui.js
function promoBanner(text) {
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
__name(promoBanner, "promoBanner");
function aiBadge(snippets, params) {
  const { lang, tone, persona, focus } = params;
  const hasRag = snippets.length > 0;
  const labels = [
    hasRag ? "\u2728 RAG" : "\u2728 AI",
    lang ? `\u{1F310} ${lang.toUpperCase()}` : "",
    tone ? `\u{1F3A8} ${tone}` : "",
    persona ? `\u{1F464} ${persona}` : "",
    focus ? `\u{1F3AF} ${focus}` : "",
    hasRag ? `\u{1F4DA} ${snippets.length} docs` : ""
  ].filter(Boolean).join(" \xB7 ");
  const srcTitle = snippets.map((s) => `${s.source} (${s.score.toFixed(1)})`).join(", ") || "no knowledge matched";
  return `
<div id="ai-badge" style="
  position:fixed;bottom:20px;right:20px;z-index:99999;
  background:${hasRag ? "linear-gradient(135deg,#7c3aed,#4f46e5)" : "linear-gradient(135deg,#ff5722,#ff8c00)"};
  color:#fff;padding:10px 18px;border-radius:50px;
  font:700 11px/1 system-ui,sans-serif;letter-spacing:.5px;
  box-shadow:0 6px 24px rgba(124,58,237,.4);cursor:default;
  display:flex;align-items:center;gap:6px;max-width:90vw;flex-wrap:wrap;
" title="Sources: ${srcTitle}">
  ${labels}
  <span style="font-size:10px;opacity:.7;font-weight:400">\xB7 ${OLLAMA_MODEL}</span>
</div>`;
}
__name(aiBadge, "aiBadge");
function escapeAttr(str) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
__name(escapeAttr, "escapeAttr");
function errorBadge(msg) {
  const safe = escapeAttr(msg.substring(0, 200));
  return `
<div id="ai-badge" style="
  position:fixed;bottom:20px;right:20px;z-index:99999;
  background:#ef4444;color:#fff;padding:10px 18px;border-radius:50px;
  font:700 12px/1 system-ui,sans-serif;
  box-shadow:0 6px 20px rgba(239,68,68,.4);
" title="${safe}">\u26A0\uFE0F AI error \u2014 check logs</div>`;
}
__name(errorBadge, "errorBadge");

// src/rewriter.js
async function extractContent(response) {
  const c = { title: "", h1: "", h2s: [], p1: "", p2: "", ctas: [] };
  let h2idx = -1;
  let pCount = 0;
  let pBuf = "";
  let pBuffering = false;
  let titleBuf = "";
  const rewriter = new HTMLRewriter().on("title", {
    text(ch) {
      titleBuf += ch.text;
    }
  }).on("h1", {
    text(ch) {
      c.h1 += ch.text;
    }
  }).on("h2", {
    element(_) {
      h2idx++;
      c.h2s.push("");
    },
    text(ch) {
      if (h2idx >= 0) c.h2s[h2idx] += ch.text;
    }
  }).on("p", {
    element(_) {
      if (pCount < 2) {
        pBuffering = true;
        pBuf = "";
      }
    },
    text(ch) {
      if (!pBuffering) return;
      pBuf += ch.text;
      if (pBuf.trim().length > 30) {
        if (pCount === 0) c.p1 = pBuf.trim();
        else c.p2 = pBuf.trim();
        pCount++;
        pBuffering = false;
      }
    }
  }).on("p a", {
    element(el) {
      if (c.ctas.length < 2) {
        c.ctas.push({ href: el.getAttribute("href") || "#", text: "" });
      }
    },
    text(ch) {
      const last = c.ctas[c.ctas.length - 1];
      if (last) last.text += ch.text;
    }
  });
  await rewriter.transform(response).arrayBuffer();
  c.title = titleBuf.trim();
  c.ctas = c.ctas.filter((a) => a.text.trim().length > 0).slice(0, 2);
  return c;
}
__name(extractContent, "extractContent");
function applyRewrites(response, rewrites, snippets, params, imageSet) {
  let h2Index = 0;
  let pCount = 0;
  let ctaIndex = 0;
  let titleDone = false;
  let pictureIdx = -1;
  function imgFor(idx) {
    if (idx === 0) return imageSet.hero;
    if (idx === 1) return imageSet.secondary;
    return imageSet.cards[idx - 2] ?? null;
  }
  __name(imgFor, "imgFor");
  return new HTMLRewriter().on("title", {
    element(el) {
      if (rewrites.title && !titleDone) {
        el.setInnerContent(rewrites.title, { html: false });
        titleDone = true;
      }
    }
  }).on("body", {
    element(el) {
      if (rewrites.banner) el.prepend(promoBanner(rewrites.banner), { html: true });
      el.append(aiBadge(snippets, params), { html: true });
    }
  }).on("h1", {
    element(el) {
      if (rewrites.h1) el.setInnerContent(rewrites.h1, { html: false });
    }
  }).on("h2", {
    element(el) {
      const key = `h2_${h2Index++}`;
      if (rewrites[key]) el.setInnerContent(rewrites[key], { html: false });
    }
  }).on("p", {
    element(el) {
      if (pCount === 0 && rewrites.p1) el.setInnerContent(rewrites.p1, { html: false });
      else if (pCount === 1 && rewrites.p2) el.setInnerContent(rewrites.p2, { html: false });
      pCount++;
    }
  }).on("p a", {
    element(el) {
      const text = rewrites[`cta_${ctaIndex++}`];
      if (text) el.setInnerContent(text, { html: false });
    }
  }).on("picture", {
    element(_) {
      pictureIdx++;
    }
  }).on("source", {
    element(el) {
      const img2 = imgFor(pictureIdx);
      if (!img2) return;
      const isMobile = (el.getAttribute("media") || "").includes("600") || (el.getAttribute("srcset") || "").includes("800");
      el.setAttribute("srcset", isMobile ? img2.srcMobile ?? img2.src : img2.src);
    }
  }).on("img", {
    element(el) {
      const img2 = imgFor(pictureIdx);
      if (!img2) return;
      el.setAttribute("src", img2.src);
      el.setAttribute("alt", img2.alt.replace(/\+/g, " "));
      if (el.getAttribute("srcset")) el.setAttribute("srcset", "");
    }
  }).transform(response);
}
__name(applyRewrites, "applyRewrites");

// scripts/image-sets.js
var BASE = "https://placehold.co";
function img(w, h, bg, fg, label) {
  const text = encodeURIComponent(label);
  return `${BASE}/${w}x${h}/${bg}/${fg}/png?text=${text}`;
}
__name(img, "img");
function set(bg, fg, labels) {
  const [hero, secondary, c1, c2, c3] = labels;
  return {
    hero: { src: img(1600, 900, bg, fg, hero), srcMobile: img(800, 450, bg, fg, hero), alt: hero },
    secondary: { src: img(800, 600, bg, fg, secondary), alt: secondary },
    cards: [
      { src: img(400, 300, bg, fg, c1), alt: c1 },
      { src: img(400, 300, bg, fg, c2), alt: c2 },
      { src: img(400, 300, bg, fg, c3), alt: c3 }
    ]
  };
}
__name(set, "set");
var FOCUS_IMAGES = {
  speed: set(
    "ff5722",
    "ffffff",
    ["Sprint+to+Glory", "Aero+Carbon+Detail", "Track+Sprint", "Wind+Tunnel", "Finish+Line"]
  ),
  climbing: set(
    "2d6a4f",
    "ffffff",
    ["Conquer+the+Col", "Lightweight+Carbon+Frame", "Mountain+Pass", "Col+du+Tourmalet", "Summit+View"]
  ),
  endurance: set(
    "1d3557",
    "a8dadc",
    ["Gran+Fondo+Ready", "All-Day+Geometry", "Peloton+Ride", "Long+Road", "Scenic+Route"]
  ),
  style: set(
    "6d2d92",
    "f8e1ff",
    ["Premium+Aesthetic", "Carbon+Sculpture", "Designer+Colourway", "Studio+Shot", "Detail+Finish"]
  )
};
var PERSONA_IMAGES = {
  pro: set(
    "212121",
    "ff5722",
    ["Pro+Peloton", "Race+Spec+Build", "WorldTour+Speed", "Power+Data", "Race+Day"]
  ),
  amateur: set(
    "ff9800",
    "212121",
    ["Club+Ride", "Weekend+Warrior", "Group+Cycling", "Coffee+Stop", "Sportive+Fun"]
  ),
  beginner: set(
    "00bcd4",
    "ffffff",
    ["Start+Your+Journey", "First+Road+Bike", "Scenic+Beginner+Route", "Learn+to+Ride", "Join+the+Fun"]
  )
};
var DEFAULT_IMAGES = set(
  "0d6efd",
  "ffffff",
  ["Cycling+Hero+Shot", "Carbon+Frame+Detail", "Epic+Routes", "Pro+Gear", "Join+the+Peloton"]
);
function resolveImageSet(params) {
  const { focus, persona } = params;
  return FOCUS_IMAGES[focus] || PERSONA_IMAGES[persona] || DEFAULT_IMAGES;
}
__name(resolveImageSet, "resolveImageSet");

// scripts/knowledge-data.js
var knowledge_data_default = [
  {
    "source": "brand-voice.md",
    "chunkIndex": 0,
    "text": "# CycleEdge Brand Voice & Messaging Guidelines\r\n\r\n## Brand Essence\r\n\r\nCycleEdge exists for riders who refuse to compromise. Our brand sits at the intersection of\r\nprecision engineering and relentless ambition. Every word we publish must reflect that duality:\r\ntechnically credible and viscerally exciting.\r\n\r\n## Tone of Voice Principles\r\n\r\n**1. Authoritative, not arrogant.**\r\nBack every claim with a number, a material grade, or a test result."
  },
  {
    "source": "brand-voice.md",
    "chunkIndex": 1,
    "text": 'grade, or a test result. Never say "best" \u2014 say\r\n"T1100G carbon with 324 ksi tensile strength." Let the spec speak. Confidence from knowledge, not bravado.\r\n\r\n**2. Momentum-forward language.**\r\nPrefer active verbs and forward motion: conquer, accelerate, pursue, elevate, carve, push.\r\nAvoid passive constructions. The rider is always the agent; the bike is the tool.\r\n\r\n**3. Short sentences for impact.**\r\nPrimary headlines: 3\u20136 words, punchy, uppercase-friendly.'
  },
  {
    "source": "brand-voice.md",
    "chunkIndex": 2,
    "text": 'ines: 3\u20136 words, punchy, uppercase-friendly. Sub-headlines can expand to one\r\nclause. Body copy maximum 2 sentences per paragraph in marketing contexts.\r\n\r\n**4. The "Pelot\xF3n Standard."**\r\nAll claims must withstand scrutiny from a professional DS (directeur sportif). If a WorldTour\r\nmechanic would raise an eyebrow, rewrite it. No vague superlatives. Data or delete.\r\n\r\n## Hero Headline Formulas\r\n\r\n- **Verb + Object + Context**: "Conquer the Col.'
  },
  {
    "source": "brand-voice.md",
    "chunkIndex": 3,
    "text": `ontext**: "Conquer the Col. Every Time."\r
- **Number + Proof Point**: "18 Watts Saved. Every Kilometer."\r
- **Challenge + Resolution**: "Mountains Don't Negotiate. Neither Do We."\r
- **Aspiration + Machine**: "Your Ambition. Our Carbon. Zero Limits."\r
\r
## Key Brand Terms (always use these exact phrases)\r
\r
- Frame material: "T1100G aerospace carbon" (not "carbon fiber" alone)\r
- Aero system: "CycleEdge Aero System (CEAS)"\r
- Wind-tunnel validation: "GST Stuttgart validated"`
  },
  {
    "source": "brand-voice.md",
    "chunkIndex": 4,
    "text": 'CEAS)"\r\n- Wind-tunnel validation: "GST Stuttgart validated"\r\n- Weight claim: "sub-6.8 kg complete build"\r\n- Smart integration: "ANT+/BLE embedded telemetry"\r\n- Groupset: "Shimano Dura-Ace R9250" or "Campagnolo Super Record EPS 13-speed"\r\n\r\n## What We Never Say\r\n\r\n- "Cheap", "affordable", "budget" \u2014 we say "value of engineering"\r\n- "Lightweight" without a number \u2014 always append the kg figure\r\n- "Best in class" without wind-tunnel or lab proof'
  },
  {
    "source": "brand-voice.md",
    "chunkIndex": 5,
    "text": 'wind-tunnel or lab proof\r\n- Passive voice in hero copy: never "speeds are achieved" \u2014 always "you achieve speed"\r\n\r\n## Emotional Arc for Landing Pages\r\n\r\n1. **Hook**: Bold challenge or provocative question (< 8 words)\r\n2. **Validate**: One sentence of technical credibility\r\n3. **Aspire**: Paint the ride experience (sensory, emotional)\r\n4. **Proof**: Spec or test result as the closing anchor\r\n5. **CTA**: Strong imperative verb + minimal friction ("Ride Now", "Configure Yours")'
  },
  {
    "source": "brand-voice.md",
    "chunkIndex": 6,
    "text": 'ative verb + minimal friction ("Ride Now", "Configure Yours")'
  },
  {
    "source": "brand_guide.md",
    "chunkIndex": 0,
    "text": `# Brand Voice: AeroCycle Elite\r
\r
## Tone of Voice\r
- **Dynamic & Aggressive:** We don't just ride; we dominate the asphalt. Use verbs like "Conquer", "Shatter", "Ascend".\r
- **Technical but Accessible:** Focus on the feeling of the technology.\r
- **Exclusivity:** Mention that our bikes are for those who settle for nothing but the podium.\r
\r
## Key Vocabulary\r
- Instead of "Fast", use "Aerodynamically optimized" or "Velocity-focused".`
  },
  {
    "source": "brand_guide.md",
    "chunkIndex": 1,
    "text": 'Velocity-focused".\r\n- Instead of "Good bike", use "Precision-engineered racing machine".\r\n- Instead of "Biking community", use "The Pelot\xF3n of Excellence".\r\n\r\n## Forbidden Words\r\n- Never use: "cheap", "affordable", "casual", "hobbyist".'
  },
  {
    "source": "product_specs.md",
    "chunkIndex": 0,
    "text": "# Technical Specifications: SLR-X Framework\r\n\r\n## Carbon Technology\r\n- **Material:** Ultra-High Modulus Toray T1100 Carbon fiber.\r\n- **Benefit:** 15% stiffer and 100g lighter than the previous SLR model.\r\n- **Process:** Nano-Resin Injection for maximum impact resistance.\r\n\r\n## Aero Cockpit\r\n- **Model:** StealthBar Gen 3.\r\n- **Integration:** 100% hidden cable routing (Internal Cable Routing - ICR).\r\n- **Aerodynamics:** Saves 12 watts at 40 km/h.\r\n\r\n## Wheelsets\r\n- **Series:** Vortex 50 Aero."
  },
  {
    "source": "product_specs.md",
    "chunkIndex": 1,
    "text": "* Saves 12 watts at 40 km/h.\r\n\r\n## Wheelsets\r\n- **Series:** Vortex 50 Aero.\r\n- **Profile:** 50mm deep-section rims with ceramic bearings for zero-friction rolling."
  },
  {
    "source": "routes-and-community.md",
    "chunkIndex": 0,
    "text": "# CycleEdge Signature Routes & Community Programs\r\n\r\n## Signature Route Series\r\n\r\nCycleEdge partners with local racing clubs to certify Signature Routes \u2014 GPS-verified segments\r\ntested by our development riders during product validation. Each route is graded using our\r\n**CycleEdge Effort Score (CES)**: a composite of elevation gain per km, average gradient of\r\nsteepest 20%, and surface quality (1\u201310 paved quality rating).\r\n\r\n### Col du Tourmalet Loop (Pyrenees, France)"
  },
  {
    "source": "routes-and-community.md",
    "chunkIndex": 1,
    "text": "ing).\r\n\r\n### Col du Tourmalet Loop (Pyrenees, France)\r\n- Distance: 87 km | Elevation: 2,860 m | CES: 9.4/10\r\n- Recommended bike: CycleEdge R1 Climb geometry with 34\xD732 compact gearing\r\n- Best season: June\u2013September | Strava segment KOM: 1:24:33\r\n\r\n### Alpe d'Huez Time Trial Ascent (French Alps)\r\n- Distance: 13.8 km | Elevation: 1,050 m | CES: 8.7/10\r\n- The 21 hairpins are numbered; each named after a Tour de France stage winner"
  },
  {
    "source": "routes-and-community.md",
    "chunkIndex": 2,
    "text": "tage winner\r\n- Recommended bike: CycleEdge R1 Race geometry, 52\xD736 chainring, power target 5.8 W/kg\r\n\r\n### Stelvio\u2013Mortirolo Double (Italian Alps)\r\n- Distance: 142 km | Elevation: 4,200 m | CES: 9.9/10 \u2014 our hardest certified route\r\n- Requires nutrition planning: 5,500+ kcal estimated expenditure\r\n- Support by CycleEdge Mobile Service Van available on booking (EU only)\r\n\r\n### Cape Rouleur (Western Cape, South Africa)\r\n- Distance: 109 km | Elevation: 2,100 m | CES: 7.8/10"
  },
  {
    "source": "routes-and-community.md",
    "chunkIndex": 3,
    "text": "- Distance: 109 km | Elevation: 2,100 m | CES: 7.8/10\r\n- Gravel-mixed: 70% paved, 30% hardpack \u2014 use CycleEdge All-Day geometry\r\n- Often used for winter training camps (April\u2013June southern hemisphere autumn)\r\n\r\n## Community Programs\r\n\r\n### CycleEdge Pelot\xF3n Club\r\nMonthly group rides in 28 cities across Europe. Members receive:\r\n- Early access to prototype testing (sign NDA at sign-up)\r\n- 15% discount on accessories and apparel\r\n- Invite to the annual CycleEdge Gran Fondo (October, Girona)"
  },
  {
    "source": "routes-and-community.md",
    "chunkIndex": 4,
    "text": "and apparel\r\n- Invite to the annual CycleEdge Gran Fondo (October, Girona)\r\n\r\n### Development Rider Program\r\nAthletes with race results at Cat 1 / Elite level may apply for the Development Rider Program:\r\n- Full bike loan for the season (R1 Race build, own fit session included)\r\n- Training data analysis by our sports science partner team\r\n- Social media partnership opportunities with @CycleEdgePro\r\n\r\n### Youth Cycling Initiative"
  },
  {
    "source": "routes-and-community.md",
    "chunkIndex": 5,
    "text": "ng Initiative\r\nCycleEdge donates 1% of every R1 sale to the Youth Cycling Initiative \u2014 funding junior\r\nracing licenses, helmets, and coaching in under-served communities across 12 countries.\r\nEach donor receives a digital certificate tracking where their contribution went.\r\n\r\n## Gear Selection Guide\r\n\r\n| Terrain         | Recommended Groupset          | Cassette    | Tyre Width |\r\n|-----------------|-------------------------------|-------------|------------|"
  },
  {
    "source": "routes-and-community.md",
    "chunkIndex": 6,
    "text": "--------------|-------------|------------|\r\n| Flat/Sprint     | Shimano Dura-Ace R9250        | 11-28T      | 25 mm      |\r\n| Climbing        | Campagnolo Super Record EPS   | 10-34T      | 28 mm      |\r\n| Mixed/Endurance | Shimano Ultegra R8170 Di2     | 11-32T      | 30 mm      |\r\n| Gravel-Road Mix | SRAM Red AXS                  | 10-36T      | 32 mm      |"
  },
  {
    "source": "technology.md",
    "chunkIndex": 0,
    "text": "# CycleEdge Frame Technology & Engineering\r\n\r\n## Carbon Grades & Material Science\r\n\r\nCycleEdge uses exclusively T1100G carbon fiber \u2014 the highest-grade aerospace carbon available for cycling.\r\nT1100G delivers a tensile strength of 324 ksi (2,235 MPa) compared to T700's 228 ksi, making our\r\nframes 42% stiffer under torsional load while maintaining a sub-6.8 kg complete build weight.\r\n\r\nOur proprietary UltraWeave layup schedule uses 16 directional carbon sheets at 0\xB0/45\xB0/90\xB0 orientations,"
  },
  {
    "source": "technology.md",
    "chunkIndex": 1,
    "text": "schedule uses 16 directional carbon sheets at 0\xB0/45\xB0/90\xB0 orientations,\r\ntuned individually for each tube section. The bottom bracket shell receives extra 0\xB0 layers for power\r\ntransfer; the chainstays are optimized with 45\xB0 bias for lateral stiffness without vertical harshness.\r\n\r\n## CycleEdge Aero System (CEAS)\r\n\r\nThe CEAS fork and frame integration was developed over 3,200 hours of CFD simulation and validated in\r\nthe GST wind tunnel in Stuttgart."
  },
  {
    "source": "technology.md",
    "chunkIndex": 2,
    "text": "the GST wind tunnel in Stuttgart. At 45 km/h, CEAS saves 18 watts compared to a round-tube benchmark\r\nat 0\xB0 yaw \u2014 a 3.1-minute advantage over a standard 180 km Gran Fondo at race pace.\r\n\r\nCEAS integrates internal cable routing through a single entry port behind the head tube, eliminating\r\nall external cable friction and reducing front-end drag by 6 watts. The integrated stem/handlebar unit\r\n(CEAS Cockpit Pro) shaves a further 4 watts and allows \xB115 mm reach adjustment without aerodynamic penalty"
  },
  {
    "source": "technology.md",
    "chunkIndex": 3,
    "text": "a further 4 watts and allows \xB115 mm reach adjustment without aerodynamic penalty.\r\n\r\n## Electronic Integration & Smart Frame\r\n\r\nThe CycleEdge R1 frame includes an embedded ANT+/BLE module in the top tube for direct power meter,\r\nheart-rate, and Di2 telemetry transmission without head-unit dongles. A rechargeable 200 mAh cell\r\ninside the top tube provides 40 hours of sensor runtime on a single USB-C charge."
  },
  {
    "source": "technology.md",
    "chunkIndex": 4,
    "text": "junction box mount is recessed flush into the top-tube underside; routing accepts both Shimano\r\nDura-Ace R9250 and Campagnolo Super Record EPS 13-speed groupsets without adapters.\r\n\r\n## Geometry Philosophy\r\n\r\nCycleEdge frames ship in three geometry variants:\r\n- **Race** \u2014 aggressive 73\xB0 seat-tube angle, 56 mm trail for maximum steering precision at speed.\r\n- **All-Day** \u2014 relaxed 72\xB0 STA, 61 mm trail for endurance comfort without sacrificing power."
  },
  {
    "source": "technology.md",
    "chunkIndex": 5,
    "text": "omfort without sacrificing power.\r\n- **Climb** \u2014 steepened 74\xB0 STA, ultrashort 405 mm chainstays to minimize weight over mountain cols.\r\n\r\nStack/reach are published in 5 mm increments from XS (450/355 mm) to XL (615/410 mm) to guarantee\r\na perfect fit using only a compatible saddle and stem."
  }
];

// worker.js
async function fetchFromAem(aemUrl, request) {
  const headers = new Headers(request.headers);
  headers.set("Accept-Encoding", "identity");
  return fetch(aemUrl, { method: request.method, headers });
}
__name(fetchFromAem, "fetchFromAem");
function buildAemUrl(url) {
  const AI_PARAMS = /* @__PURE__ */ new Set(["ai", "mode", "lang", "tone", "persona", "focus", "cta"]);
  const rawPath = url.pathname;
  const isRoot = rawPath === "/" || rawPath === "/index";
  const aemPath = isRoot ? "/index.plain.html" : rawPath;
  const aemUrl = new URL(`${AEM_ORIGIN}${aemPath}`);
  url.searchParams.forEach((val, key) => {
    if (!AI_PARAMS.has(key)) aemUrl.searchParams.set(key, val);
  });
  return aemUrl.toString();
}
__name(buildAemUrl, "buildAemUrl");
var worker_default = {
  async fetch(request) {
    const url = new URL(request.url);
    const mode = url.searchParams.get("mode") || "";
    const ai = url.searchParams.get("ai") === "true";
    const lang = url.searchParams.get("lang") || "";
    const tone = url.searchParams.get("tone") || "";
    const persona = url.searchParams.get("persona") || "";
    const focus = url.searchParams.get("focus") || "";
    const cta = url.searchParams.get("cta") || "";
    const params = { lang, tone, persona, focus, cta };
    const aemRes = await fetchFromAem(buildAemUrl(url), request);
    const isHtml = (aemRes.headers.get("content-type") || "").includes("text/html");
    if (!isHtml || !ai && mode !== "ai") return aemRes;
    const imageSet = resolveImageSet(params);
    if (mode === "ai" && !ai) {
      return new HTMLRewriter().on("title", { element(el) {
        el.setInnerContent("CycleEdge \xB7 AI Demo", { html: false });
      } }).on("h1", { element(el) {
        el.setInnerContent("AEM + RAG: Intelligence at the Edge", { html: false });
      } }).on("body", {
        element(el) {
          el.prepend(promoBanner("\u26A1 Static AI Demo \u2014 no Ollama required"), { html: true });
          el.append(aiBadge([], { tone: "static demo" }), { html: true });
        }
      }).transform(aemRes);
    }
    const content = await extractContent(aemRes.clone());
    if (!content.h1.trim() && content.h2s.length === 0) {
      const err = `No headings found \u2014 check the AEM page has <h1>/<h2>`;
      console.error("[worker]", err);
      return new HTMLRewriter().on("body", { element(el) {
        el.append(errorBadge(err), { html: true });
      } }).transform(aemRes);
    }
    const queryText = [
      content.h1,
      content.p1,
      persona ? PERSONA_DESCRIPTIONS[persona] || persona : "",
      focus ? FOCUS_DESCRIPTIONS[focus] || focus : ""
    ].filter(Boolean).join(" ").substring(0, 500);
    const snippets = searchKnowledge(queryText, knowledge_data_default, TOP_K);
    console.log(`[worker] Params  : lang=${lang || "-"} tone=${tone || "-"} persona=${persona || "-"} focus=${focus || "-"} cta=${cta || "-"}`);
    console.log(`[worker] Query   : "${queryText.substring(0, 70)}..."`);
    console.log(`[worker] Matches : ${snippets.map((s) => `${s.source}(${s.score.toFixed(1)})`).join(", ") || "none"}`);
    let rewrites;
    try {
      const prompt = buildPrompt(content, snippets, params);
      const raw = await askOllama(prompt);
      rewrites = parseRewrites(raw);
      if (!rewrites) throw new Error(`Non-JSON from Ollama: ${raw.substring(0, 200)}`);
      console.log(`[worker] Rewrites: ${Object.keys(rewrites).join(", ")}`);
    } catch (err) {
      console.error("[worker] Ollama error:", err.message);
      return new HTMLRewriter().on("body", { element(el) {
        el.append(errorBadge(err.message), { html: true });
      } }).transform(aemRes);
    }
    return applyRewrites(aemRes, rewrites, snippets, params, imageSet);
  }
};

// ../usr/local/lib/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../usr/local/lib/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    return Response.json(error, {
      status: 500,
      headers: { "MF-Experimental-Error-Stack": "true" }
    });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-8DS00c/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// ../usr/local/lib/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-8DS00c/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=worker.js.map
