# CycleEdge AI Worker — AEM EDS + Cloudflare Workers + Ollama

An educational reference project that shows how to add a real-time AI
personalisation layer on top of an **Adobe Experience Manager Edge Delivery
Services** (AEM EDS) site — without touching the CMS.

The Cloudflare Worker acts as a proxy that intercepts page requests, runs a
lightweight **RAG pipeline** (BM25 keyword search + Ollama LLM), and rewrites
headings, paragraphs, images, and CTAs on the fly — all inside Docker.

---

## Architecture

```
Browser
  │
  ▼
Cloudflare Worker  (wrangler dev — port 8787)
  │  ① Fetch page HTML from AEM
  │  ② BM25 search across knowledge/*.md
  │  ③ Build RAG prompt
  │  ④ Ask Ollama → JSON rewrites
  │  ⑤ Apply rewrites with HTMLRewriter
  ▼
Browser sees personalised page
          ▲
          │  AEM EDS CLI  (aem up — port 3000)
          │  serves site/ content locally
          │
      Ollama  (port 11434)
      runs mistral inside the same container
```

Everything runs inside a single Docker container. No cloud services needed.

---

## Prerequisites

| Tool | Version |
|------|---------|
| Docker Desktop | ≥ 4.x |
| Node.js (host, for knowledge scripts) | ≥ 22 |
| ~6 GB free disk space | (for Docker image + Ollama mistral model) |

---

## Quick Start

```bash
# 1. Clone this repo
git clone <your-gitlab-url> aem-eds-ai-lab
cd aem-eds-ai-lab

# 2. (Optional) Rebuild the knowledge index if you edited knowledge/*.md
npm run knowledge:build

# 3. Start everything (first run downloads the mistral model — ~4 GB)
npm run dev
# or: docker compose up

# 4. Open in your browser:
#   AEM page (original):   http://localhost:3000/
#   Worker proxy:          http://localhost:8787/
#   AI demo (no Ollama):   http://localhost:8787/?mode=ai
#   Full RAG rewrite:      http://localhost:8787/?ai=true
```

> **First-run notice:** The container downloads the `mistral` model (~4 GB)
> on the first start. Subsequent starts are instant because the model is
> stored in the `ollama-data` Docker volume.

---

## URL Parameters

The worker reads the following query parameters and strips them before
forwarding requests to AEM:

| Parameter | Values | Effect |
|-----------|--------|--------|
| *(none)* | — | Transparent proxy — page served as-is |
| `?mode=ai` | — | **Static demo** — rewrites headings without Ollama |
| `?ai=true` | — | **Full RAG pipeline** — BM25 + Ollama rewrite |
| `&lang=XX` | e.g. `ru`, `de`, `fr` | Translate all copy to language XX |
| `&tone=X` | `motivational` \| `professional` \| `poetic` \| `casual` | Writing tone |
| `&persona=X` | `pro` \| `amateur` \| `beginner` | Target audience |
| `&focus=X` | `speed` \| `climbing` \| `endurance` \| `style` | Content angle + images |
| `&cta=X` | any text | Override primary CTA button text |

### Example URLs

```
# Russian + motivational for a beginner
http://localhost:8787/?ai=true&lang=ru&tone=motivational&persona=beginner

# Pro climber persona
http://localhost:8787/?ai=true&persona=pro&focus=climbing

# Override the CTA button
http://localhost:8787/?ai=true&cta=Book+a+Demo
```

---

## Project Structure

```
.
├── worker.js                  ← Worker entry point (thin orchestrator)
├── wrangler.toml              ← Cloudflare Worker config
├── docker-compose.yml         ← Container + optional Qdrant service
├── Dockerfile                 ← Node 22 + AEM CLI + Wrangler + Ollama
├── package.json
│
├── src/                       ← Worker business logic (ESM modules)
│   ├── config.js              ← Shared constants (URLs, model name, TOP_K)
│   ├── ollama.js              ← Ollama HTTP client with timeout
│   ├── bm25.js                ← In-memory BM25 keyword search
│   ├── prompt.js              ← RAG prompt builder + JSON response parser
│   ├── rewriter.js            ← HTMLRewriter: page content extraction + DOM rewrite
│   └── ui.js                  ← HTML fragments: AI badge, promo banner, error badge
│
├── scripts/                   ← Build tools + static data
│   ├── build-knowledge.js     ← Reads knowledge/*.md → writes knowledge-data.js
│   ├── watch-knowledge.js     ← File watcher: auto-runs build-knowledge.js on change
│   ├── image-sets.js          ← Image sets keyed by focus / persona
│   └── knowledge-data.js      ← ⚙️ Auto-generated — do not edit by hand
│
└── knowledge/                 ← Your content (edit these!)
    ├── brand-voice.md
    ├── technology.md
    └── routes-and-community.md
```

---

## Editing the Knowledge Base

The RAG system answers questions using markdown files in `knowledge/`.
To add or update content:

```bash
# Option A — rebuild once
npm run knowledge:build

# Option B — watch for changes (rebuilds automatically)
npm run knowledge:watch
```

After rebuilding, restart Wrangler (or let hot-reload pick it up):

```bash
npm run docker:shell
# inside container:
# Ctrl+C wrangler, then: wrangler dev
```

---

## How the RAG Pipeline Works

> This section is intended for students studying the code.

### 1 — Content Extraction (`src/rewriter.js → extractContent`)

The Worker fetches the raw AEM page HTML and runs a **single HTMLRewriter
pass** to extract:

- `<title>`, `<h1>`, up to 5 `<h2>` headings
- First two substantial `<p>` blocks
- Up to two CTA links (`<p><a>`)

HTMLRewriter is a streaming HTML parser — it never builds a full DOM tree,
making it extremely memory-efficient.

### 2 — BM25 Knowledge Retrieval (`src/bm25.js`)

The extracted headings + active persona/focus descriptions form a **query
string**. This is scored against every chunk in `scripts/knowledge-data.js`
using a simplified BM25 algorithm (TF normalised by document length, IDF = 1).

BM25 is a proven probabilistic retrieval function used by search engines.
The in-memory approach avoids the need for a vector database at the cost of
semantic understanding — acceptable for a local learning environment.

### 3 — Prompt Building (`src/prompt.js → buildPrompt`)

The top-K knowledge snippets are injected into a structured prompt alongside:
- Current page content (extracted in step 1)
- Active tone/language/persona/focus/cta instructions
- An explicit instruction to return **only** a JSON object

Constraining the LLM to return JSON makes the response machine-readable
without a second parsing round-trip.

### 4 — LLM Call (`src/ollama.js → askOllama`)

The prompt is sent to Ollama's `/api/generate` endpoint with `stream: false`.
The response is the model's completion as a single JSON payload.

A 120-second AbortController timeout prevents the Worker from hanging if
Ollama is slow to respond (e.g. first cold load of the model).

### 5 — DOM Rewrite (`src/rewriter.js → applyRewrites`)

All rewrites (title, h1, h2s, paragraphs, CTA text, images, banner, badge)
are applied in a **single HTMLRewriter pass**. This keeps the response path
efficient: the page HTML streams through the Worker without being buffered.

---

## npm Scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | `docker compose up` (start everything) |
| `npm run docker:build` | Rebuild Docker image |
| `npm run docker:up` | Start in detached mode |
| `npm run docker:down` | Stop all containers |
| `npm run docker:shell` | Open bash inside the container |
| `npm run knowledge:build` | Generate `scripts/knowledge-data.js` from `knowledge/*.md` |
| `npm run knowledge:watch` | Auto-rebuild knowledge index on file changes |

---

## Optional: Qdrant Vector Database

A `qdrant` service is defined in `docker-compose.yml` but kept behind a
Docker Compose *profile* so it does not start by default.

If you want to experiment with vector search (requires significant RAM):

```bash
docker compose --profile vector up
```

Qdrant will be available at `http://localhost:6333`.

---

## Troubleshooting

| Problem | Solution |
|---------|----------|
| Worker returns page unchanged | Ensure `?ai=true` is in the URL and Ollama has finished loading |
| `No headings found` error badge | The AEM page may be using gzip — verify `Accept-Encoding: identity` is being sent |
| Ollama times out | First model load takes time; wait 2–3 min or run `ollama pull mistral` in the container shell |
| Port already in use | Run `docker compose down` to stop previous containers |
| `wrangler dev` not accessible | Check `wrangler.toml` has `ip = "0.0.0.0"` in `[dev]` |

---

## License

MIT — free to use for learning and experimentation.
