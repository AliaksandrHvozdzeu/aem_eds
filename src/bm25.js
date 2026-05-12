/**
 * Lightweight BM25 search over an in-memory knowledge array.
 *
 * Each item in the knowledge array must have a { text: string, source: string }.
 */

const K1 = 1.5;
const B  = 0.75;

export function tokenize(text) {
  return text.toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length > 2);
}

function termFreqMap(tokens) {
  const tf = {};
  for (const t of tokens) tf[t] = (tf[t] || 0) + 1;
  return tf;
}

function scoreChunk(queryTokens, chunkText, avgDocLen) {
  const docTokens = tokenize(chunkText);
  const docLen    = docTokens.length;
  const tf        = termFreqMap(docTokens);
  let score       = 0;
  for (const qt of queryTokens) {
    const f = tf[qt] || 0;
    if (f === 0) continue;
    score += (f * (K1 + 1)) / (f + K1 * (1 - B + B * (docLen / avgDocLen)));
  }
  return score;
}

/**
 * Search the knowledge array and return the top-K most relevant chunks.
 *
 * @param {string}   queryText - text to search for
 * @param {Array}    knowledge - array of { source, text, ... }
 * @param {number}   topK
 * @returns {Array}  scored chunks sorted by relevance desc
 */
export function searchKnowledge(queryText, knowledge, topK = 4) {
  const queryTokens = tokenize(queryText);
  if (queryTokens.length === 0 || knowledge.length === 0) return [];

  const avgDocLen = knowledge.reduce((s, c) => s + tokenize(c.text).length, 0)
                    / knowledge.length;

  return knowledge
    .map(chunk => ({ ...chunk, score: scoreChunk(queryTokens, chunk.text, avgDocLen) }))
    .filter(c => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}
