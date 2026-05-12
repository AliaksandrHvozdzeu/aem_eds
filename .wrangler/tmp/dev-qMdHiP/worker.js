var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
var OLLAMA_URL = "http://localhost:11434/api/generate";
var OLLAMA_MODEL = "mistral";
var AEM_ORIGIN = "http://localhost:3000";
async function askOllama(prompt) {
  const res = await fetch(OLLAMA_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: OLLAMA_MODEL, prompt, stream: false })
  });
  if (!res.ok) throw new Error(`Ollama responded ${res.status} ${res.statusText}`);
  const data = await res.json();
  return data.response.trim();
}
__name(askOllama, "askOllama");
async function extractContent(response) {
  const content = {
    h1: "",
    h2s: [],
    // all h2 texts in DOM order
    p: ""
    // first substantial paragraph
  };
  let currentH2 = -1;
  let pCaptured = false;
  let pBuffering = false;
  let pBuffer = "";
  const rewriter = new HTMLRewriter().on("h1", {
    text(chunk) {
      content.h1 += chunk.text;
    }
  }).on("h2", {
    element(_el) {
      currentH2++;
      content.h2s.push("");
    },
    text(chunk) {
      if (currentH2 >= 0) content.h2s[currentH2] += chunk.text;
    }
  }).on("p", {
    element(_el) {
      if (!pCaptured) {
        pBuffering = true;
        pBuffer = "";
      }
    },
    text(chunk) {
      if (pBuffering) pBuffer += chunk.text;
      if (pBuffering && pBuffer.trim().length > 40) {
        content.p = pBuffer.trim();
        pCaptured = true;
        pBuffering = false;
      }
    }
  });
  await rewriter.transform(response).arrayBuffer();
  return content;
}
__name(extractContent, "extractContent");
function buildPrompt(content, lang, tone) {
  const toneClause = tone ? `Use a ${tone} tone throughout.` : "Use an exciting, energetic, premium cycling brand tone.";
  const langClause = lang ? `Write EVERY value in ${lang} language.` : "Write in English.";
  const h2Inputs = content.h2s.slice(0, 5).map((t, i) => `  "h2_${i}": ${JSON.stringify(t.trim())}`).join(",\n");
  const h2Outputs = content.h2s.slice(0, 5).map((_t, i) => `  "h2_${i}": "..."`).join(",\n");
  return `You are a senior copywriter for a premium professional road cycling brand.
${toneClause}
${langClause}

Rewrite the following cycling website copy. Return ONLY a single valid JSON object \u2014 no markdown fences, no extra text.

Current page content:
{
  "h1": ${JSON.stringify(content.h1.trim())},
${h2Inputs},
  "p": ${JSON.stringify(content.p.trim().substring(0, 300))}
}

Expected output (same JSON keys, rewritten values):
{
  "h1": "...",
${h2Outputs},
  "p": "..."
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
function aiBadge(lang, tone) {
  const labels = [
    "\u2728 AI",
    lang ? `\u{1F310} ${lang.toUpperCase()}` : "",
    tone ? `\u{1F3A8} ${tone}` : ""
  ].filter(Boolean).join(" \xB7 ");
  return `
<div id="ai-badge" style="
  position:fixed;bottom:20px;right:20px;z-index:99999;
  background:linear-gradient(135deg,#ff5722,#ff8c00);
  color:#fff;padding:10px 18px;border-radius:50px;
  font:700 12px/1 system-ui,sans-serif;letter-spacing:.6px;
  box-shadow:0 6px 24px rgba(255,87,34,.5);cursor:default;
  display:flex;align-items:center;gap:6px;
" title="Content rewritten by Ollama (${OLLAMA_MODEL})">
  ${labels}
  <span style="font-size:10px;opacity:.75;font-weight:400">\xB7 ${OLLAMA_MODEL}</span>
</div>`;
}
__name(aiBadge, "aiBadge");
function errorBadge(msg) {
  return `
<div id="ai-badge" style="
  position:fixed;bottom:20px;right:20px;z-index:99999;
  background:#ef4444;color:#fff;
  padding:10px 18px;border-radius:50px;
  font:700 12px/1 system-ui,sans-serif;
  box-shadow:0 6px 20px rgba(239,68,68,.4);
" title="${msg}">\u26A0\uFE0F Ollama unavailable</div>`;
}
__name(errorBadge, "errorBadge");
function applyRewrites(response, rewrites, lang, tone) {
  let h2Index = 0;
  let pRewritten = false;
  return new HTMLRewriter().on("h1", {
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
      if (rewrites.p && !pRewritten) {
        pRewritten = true;
        el.setInnerContent(rewrites.p, { html: false });
      }
    }
  }).on("body", {
    element(el) {
      el.append(aiBadge(lang, tone), { html: true });
    }
  }).transform(response);
}
__name(applyRewrites, "applyRewrites");
var worker_default = {
  async fetch(request) {
    const url = new URL(request.url);
    const mode = url.searchParams.get("mode");
    const ai = url.searchParams.get("ai") === "true";
    const lang = url.searchParams.get("lang") || "";
    const tone = url.searchParams.get("tone") || "";
    const aemUrl = new URL(`${AEM_ORIGIN}${url.pathname}`);
    url.searchParams.forEach((val, key) => {
      if (!["ai", "mode", "lang", "tone"].includes(key))
        aemUrl.searchParams.set(key, val);
    });
    const aemRes = await fetch(aemUrl.toString(), {
      method: request.method,
      headers: request.headers
    });
    const contentType = aemRes.headers.get("content-type") || "";
    const isHtml = contentType.includes("text/html");
    if (!isHtml || !ai && mode !== "ai") return aemRes;
    if (mode === "ai" && !ai) {
      return new HTMLRewriter().on("h1", {
        element(el) {
          el.setInnerContent("AEM + AI: Intelligence Delivered at the Edge", { html: false });
        }
      }).on("h2", {
        element(el) {
          const staticH2s = ["Crafted for Champions", "Beyond the Horizon", "Elite Equipment"];
          const idx = el._idx = (el._idx ?? -1) + 1;
          el.setInnerContent(staticH2s[0], { html: false });
        }
      }).on("body", {
        element(el) {
          el.append(aiBadge("", "static demo"), { html: true });
        }
      }).transform(aemRes);
    }
    const cloned = aemRes.clone();
    const pageContent = await extractContent(cloned);
    let rewrites;
    try {
      const prompt = buildPrompt(pageContent, lang, tone);
      const raw = await askOllama(prompt);
      rewrites = parseRewrites(raw);
      if (!rewrites) throw new Error("Could not parse JSON from Ollama response");
    } catch (err) {
      console.error("[worker] Ollama error:", err.message);
      return new HTMLRewriter().on("body", {
        element(el) {
          el.append(errorBadge(err.message), { html: true });
        }
      }).transform(aemRes);
    }
    return applyRewrites(aemRes, rewrites, lang, tone);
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

// .wrangler/tmp/bundle-9ki2Y1/middleware-insertion-facade.js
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

// .wrangler/tmp/bundle-9ki2Y1/middleware-loader.entry.ts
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
