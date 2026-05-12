import { OLLAMA_URL, OLLAMA_MODEL } from './config.js';

/**
 * Send a prompt to Ollama and return the model's raw text response.
 *
 * Uses `stream: false` so the entire completion arrives as a single JSON
 * payload rather than a streaming NDJSON sequence.
 *
 * @param {string} prompt     - The prompt to send to the model.
 * @param {number} timeoutMs  - Abort after this many milliseconds (default: 120 s).
 *                              Set to 0 to disable the timeout.
 * @returns {Promise<string>} The model's response text (trimmed).
 * @throws {Error} If Ollama returns a non-2xx status or if the request times out.
 */
export async function askOllama(prompt, timeoutMs = 120_000) {
  const controller = new AbortController();
  const timer = timeoutMs > 0
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;

  try {
    const res = await fetch(`${OLLAMA_URL}/api/generate`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ model: OLLAMA_MODEL, prompt, stream: false }),
      signal:  controller.signal,
    });

    if (!res.ok) {
      throw new Error(`Ollama responded ${res.status} ${res.statusText}`);
    }

    const data = await res.json();
    return data.response.trim();
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(`Ollama request timed out after ${timeoutMs / 1000} s`);
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
