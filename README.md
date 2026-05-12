# CycleEdge AI Worker

> **Educational project** — AEM Edge Delivery Services · Cloudflare Workers · Ollama RAG · Docker

Demonstrates how to add a **real-time AI personalisation layer** on top of an
Adobe Experience Manager Edge Delivery Services site **without touching the CMS**.

A Cloudflare Worker intercepts every page request, runs a local RAG pipeline
(BM25 keyword search + Ollama LLM), and rewrites headings, paragraphs, images,
and CTA buttons on the fly — all inside Docker, no cloud services required.

---

## What You'll Learn

| Topic | Where |
|-------|-------|
| Cloudflare Workers & `HTMLRewriter` streaming API | `worker.js`, `src/rewriter.js` |
| RAG with in-memory BM25 keyword search (no vector DB) | `src/bm25.js` |
| Structured LLM prompting (JSON output) | `src/prompt.js` |
| Ollama local LLM API (`mistral`) | `src/ollama.js` |
| AEM Edge Delivery Services local development | `site/` + `wrangler.toml` |
| Docker: single-container multi-process setup | `Dockerfile`, `docker-compose.yml` |
| Knowledge indexing pipeline (Node.js build script) | `scripts/build-knowledge.js` |

---

## Architecture

```
Browser request
       │
       ▼
┌──────────────────────────────────────────────────────┐
│  Cloudflare Worker   (wrangler dev — :8787)          │
│                                                      │
│  1. fetch page HTML from AEM (:3000)                 │
│  2. extract content with HTMLRewriter (streaming)    │
│  3. BM25 search → top-K knowledge snippets           │
│  4. build RAG prompt (content + snippets + params)   │
│  5. POST /api/generate → Ollama (:11434) → JSON      │
│  6. applyRewrites with HTMLRewriter (streaming)      │
└──────────────────────────────────────────────────────┘
       │
       ▼
 Personalised page delivered to browser

─────────────────────────────────────────────────────────

All three services run inside one Docker container:

  ┌─────────────────────────────────────────┐
  │  Docker container  aem-ai-lab           │
  │                                         │
  │  ● aem up         :3000  (AEM EDS CLI)  │
  │  ● wrangler dev   :8787  (CF Worker)    │
  │  ● ollama serve   :11434 (LLM server)   │
  └─────────────────────────────────────────┘
```

---

## Prerequisites

| Requirement | Details |
|-------------|---------|
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | ≥ 4.x, running |
| Node.js (host machine only) | ≥ 22 — for `npm run knowledge:build` |
| Free disk space | ~6 GB (Docker image + mistral model ~4 GB) |
| RAM | 8 GB+ recommended (mistral needs ~5 GB) |

---

## Quick Start

```bash
# 1. Clone the repo
git clone <your-gitlab-url> cycle-edge-ai
cd cycle-edge-ai

# 2. Build the knowledge index (required before first run)
npm run knowledge:build

# 3. Start everything
#    First run: downloads the mistral model (~4 GB) — takes a few minutes
npm run dev
```

Once the container is up, open your browser:

| URL | What you see |
|-----|-------------|
| `http://localhost:3000/` | AEM page — original content, no AI |
| `http://localhost:8787/` | Worker proxy — transparent (no params = pass-through) |
| `http://localhost:8787/?mode=ai` | Static demo — instant rewrite, **no Ollama needed** |
| `http://localhost:8787/?ai=true` | Full RAG — BM25 + mistral rewrites the page |

> **First-run note:** `dev-start` (baked into the Docker image) automatically
> clones the AEM boilerplate into `site/`, runs `npm install`, waits for Ollama
> to be ready, and pulls `mistral` if it's not already cached. Subsequent starts
> are instant because models are stored in the `ollama-data` Docker volume.

---

## URL Parameters

All parameters are stripped from the URL before forwarding to AEM.

| Parameter | Values | Effect |
|-----------|--------|--------|
| *(none)* | — | Transparent proxy — page returned as-is |
| `?mode=ai` | — | **Static demo** — rewrites `<h1>` and `<title>` without Ollama |
| `?ai=true` | — | **Full RAG pipeline** — BM25 retrieval + Ollama rewrite |
| `&lang=XX` | `ru` · `de` · `fr` · `es` · … | Translate all rewritten copy to this language |
| `&tone=X` | `motivational` · `professional` · `poetic` · `casual` | LLM writing tone |
| `&persona=X` | `pro` · `amateur` · `beginner` | Target audience (affects copy + images) |
| `&focus=X` | `speed` · `climbing` · `endurance` · `style` | Content angle + image set |
| `&cta=X` | any text | Override the primary CTA button text |

Combine freely — all parameters work together:

```
# Russian motivational copy for beginners
http://localhost:8787/?ai=true&lang=ru&tone=motivational&persona=beginner

# Pro climber — technical jargon, mountain imagery
http://localhost:8787/?ai=true&persona=pro&focus=climbing

# Translate + custom CTA
http://localhost:8787/?ai=true&lang=de&cta=Jetzt+entdecken

# Static demo — no Ollama, instant response
http://localhost:8787/?mode=ai
```

---

## Project Structure

```
cycle-edge-ai/
│
├── worker.js                 ← Entry point: HTTP routing + RAG orchestration
├── wrangler.toml             ← Cloudflare Worker dev config (port, ip, compatibility)
├── Dockerfile                ← Node 22 + AEM CLI + Wrangler + Ollama + dev-start script
├── docker-compose.yml        ← Main service + optional Qdrant (--profile vector)
├── package.json
│
├── src/                      ← Worker business logic — ESM modules
│   ├── config.js             ← Shared constants: URLs, model name, TOP_K
│   ├── ollama.js             ← Ollama HTTP client (POST /api/generate, 120 s timeout)
│   ├── bm25.js               ← In-memory BM25 keyword search over knowledge chunks
│   ├── prompt.js             ← RAG prompt builder + Ollama JSON response parser
│   ├── rewriter.js           ← extractContent() + applyRewrites() via HTMLRewriter
│   └── ui.js                 ← HTML fragments: promo banner · AI badge · error badge
│
├── scripts/                  ← Host-side build tools + generated data
│   ├── build-knowledge.js    ← Reads knowledge/*.md → generates knowledge-data.js
│   ├── watch-knowledge.js    ← Watches knowledge/ and auto-runs build-knowledge.js
│   ├── image-sets.js         ← Curated image sets keyed by focus / persona
│   └── knowledge-data.js     ← ⚙ AUTO-GENERATED — run `npm run knowledge:build`
│
├── knowledge/                ← Markdown files that form the RAG knowledge base
│   ├── brand-voice.md        ← Brand tone, values, messaging guidelines
│   ├── brand_guide.md        ← Visual identity and naming conventions
│   ├── technology.md         ← Frame materials, components, technical specs
│   ├── product_specs.md      ← Model lineup, geometry, pricing tiers
│   └── routes-and-community.md ← Rides, events, ambassador programme
│
└── site/                     ← AEM boilerplate (auto-cloned on first container start)
    ├── index.plain.html      ← Cycling landing page — the Worker rewrites this
    └── styles/
        └── cycling-theme.css ← Custom CSS design system
```

---

## How the RAG Pipeline Works

> Read this alongside the source files for maximum learning value.

### Step 1 · Content Extraction — `src/rewriter.js → extractContent()`

The Worker fetches the raw AEM HTML and runs a **single streaming HTMLRewriter
pass** to extract the content it will rewrite:

- `<title>` text
- `<h1>` and up to 5 `<h2>` headings
- First two substantial `<p>` blocks (≥ 30 chars)
- Up to two CTA anchor links inside `<p>` tags

`HTMLRewriter` is a streaming SAX-like parser — it never builds a full DOM tree,
so memory usage stays flat regardless of page size.

### Step 2 · BM25 Knowledge Retrieval — `src/bm25.js → searchKnowledge()`

The extracted `h1` + `p1` text is combined with the active `persona` and `focus`
descriptions to form a **query string**. This is scored against every pre-built
chunk in `scripts/knowledge-data.js` using **BM25** — the same probabilistic
ranking function used by Elasticsearch and Solr.

The implementation is ~30 lines of plain JavaScript with no dependencies,
making it easy to study the algorithm directly in `src/bm25.js`.

> **Why not vector search?**  
> Embedding models require significant RAM (270 MB+ just for the model weights)
> on top of the `mistral` model already loaded. BM25 is zero-overhead and
> works well for a constrained local environment. The optional Qdrant service
> in `docker-compose.yml` is provided for when you're ready to upgrade.

### Step 3 · Prompt Building — `src/prompt.js → buildPrompt()`

The top-K knowledge snippets are injected into a structured prompt together with:

- Current page content (from Step 1)
- Active instruction clauses (tone, language, persona, focus, CTA override)
- A strict instruction to return **only** a valid JSON object

Constraining the output to JSON avoids a second parsing round-trip and makes
the response deterministic for downstream processing.

### Step 4 · LLM Generation — `src/ollama.js → askOllama()`

The prompt is sent to Ollama's `/api/generate` endpoint with `stream: false`
so the entire completion arrives as a single JSON payload.

An **AbortController** timeout (120 s) prevents the Worker from hanging if
Ollama is still loading the model on its first cold start.

### Step 5 · DOM Rewrite — `src/rewriter.js → applyRewrites()`

All rewrites — `title`, `h1`, up to 5 `h2`s, `p1`, `p2`, CTA button texts,
`<picture>` / `<source>` / `<img>` URLs, the promo banner, and the AI badge —
are applied in a **single HTMLRewriter pass**. The response body streams through
the Worker without being fully buffered in memory.

---

## Editing the Knowledge Base

The files in `knowledge/` are plain Markdown. Edit them on your **host machine**
(not inside Docker), then rebuild the index:

```bash
# One-off rebuild
npm run knowledge:build

# Auto-rebuild on every save (recommended while editing)
npm run knowledge:watch
```

`build-knowledge.js` reads all `.md` files recursively, splits them into
overlapping 500-character chunks (80 char overlap, sentence-boundary snapping),
and writes `scripts/knowledge-data.js` — a plain ES module imported by the
Worker at startup.

After rebuilding, Wrangler's hot-reload picks up the new file automatically.
If it doesn't, restart via:

```bash
npm run docker:shell
# inside the container:
wrangler dev
```

---

## npm Scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | `docker compose up` — start all services with live logs |
| `npm run docker:build` | Rebuild the Docker image |
| `npm run docker:up` | Start in detached mode (background) |
| `npm run docker:down` | Stop and remove containers |
| `npm run docker:shell` | Open a bash shell inside the running container |
| `npm run aem:up` | Manually start `aem up` inside the container |
| `npm run wrangler:dev` | Manually start `wrangler dev` inside the container |
| `npm run knowledge:build` | Generate `scripts/knowledge-data.js` from `knowledge/*.md` |
| `npm run knowledge:watch` | Watch `knowledge/` and auto-rebuild on any `.md` change |

---

## Optional: Qdrant Vector Database

A `qdrant` service is defined in `docker-compose.yml` behind a Docker Compose
[profile](https://docs.docker.com/compose/profiles/) so it does **not** start
by default.

```bash
# Start Qdrant alongside the main container
docker compose --profile vector up
```

Qdrant REST API: `http://localhost:6333`

To use it, you would replace the BM25 call in `worker.js` with a vector search
against Qdrant, and generate embeddings with `nomic-embed-text` via Ollama's
`/api/embeddings` endpoint.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---------|-------------|-----|
| Page unchanged at `?ai=true` | Ollama still loading the model | Wait 2–3 min on first run; watch container logs |
| `⚠️ AI error — check logs` badge | Ollama timeout or invalid JSON response | Check `docker logs aem-ai-lab`; retry after model is warm |
| `No headings found` error | Page returned non-HTML or has no `<h1>` | Check AEM is running at `:3000` and the page has headings |
| Port already in use | Previous container still running | `npm run docker:down`, then `npm run dev` |
| `wrangler dev` unreachable from host | Missing bind config | Confirm `wrangler.toml` has `ip = "0.0.0.0"` under `[dev]` |
| Knowledge changes not reflected | `knowledge-data.js` not rebuilt | Run `npm run knowledge:build` on the host, then check Wrangler hot-reload |
| Docker Desktop crashes / OOM | Mistral + other models loaded simultaneously | Ensure only one large model is loaded; avoid pulling embedding models while mistral is hot |

---

## License

MIT — free to use, modify, and share for learning and experimentation.
