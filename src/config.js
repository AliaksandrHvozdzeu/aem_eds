/**
 * Shared constants for all worker modules.
 *
 * Both Ollama and AEM run inside the same Docker container, so localhost
 * is the correct address from the worker's perspective.
 */

/** Ollama API base URL (no trailing slash). */
export const OLLAMA_URL   = 'http://localhost:11434';

/** Ollama model to use for text generation. */
export const OLLAMA_MODEL = 'mistral';

/** AEM EDS CLI local server (aem up --addr 0.0.0.0). */
export const AEM_ORIGIN   = 'http://localhost:3000';

/** Number of BM25 knowledge snippets to inject into the RAG prompt. */
export const TOP_K        = 4;
