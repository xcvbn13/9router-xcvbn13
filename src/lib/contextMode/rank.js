// In-memory BM25 ranking used by Context Mode. Upstream scores chunks with SQLite
// FTS5 (porter tokenizer); 9router's DB layer spans SQLite and Postgres, so the
// same BM25 model is computed in JS over the candidate chunks.

const TOKEN_RE = /[\p{L}\p{N}_]+/gu;

function tokenize(text) {
  const out = [];
  if (typeof text !== "string" || !text) return out;
  const lower = text.toLowerCase();
  let m;
  TOKEN_RE.lastIndex = 0;
  while ((m = TOKEN_RE.exec(lower)) !== null) out.push(m[0]);
  return out;
}

const K1 = 1.2;
const B = 0.75;

/**
 * Score each text against query. mode "all" requires every query term in the
 * text (FTS AND); "any" matches any term weighted by BM25 IDF. Returns one
 * score per text (>0 for match, 0 otherwise), same index.
 */
export function rankTexts(texts, query, mode = "all") {
  const scores = texts.map(() => 0);
  const terms = [...new Set(tokenize(query))];
  if (terms.length === 0 || texts.length === 0) return scores;

  const docs = texts.map((t) => {
    const tokens = tokenize(t);
    const tf = new Map();
    for (const tok of tokens) tf.set(tok, (tf.get(tok) || 0) + 1);
    return { tf, len: tokens.length };
  });
  const N = docs.length;
  const avgLen = docs.reduce((sum, d) => sum + d.len, 0) / N || 1;

  for (const term of terms) {
    let df = 0;
    for (const d of docs) if (d.tf.has(term)) df += 1;
    if (df === 0) continue;
    const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
    for (let i = 0; i < N; i++) {
      const f = docs[i].tf.get(term) || 0;
      if (f === 0) continue;
      const norm = (f * (K1 + 1)) / (f + K1 * (1 - B + (B * docs[i].len) / avgLen));
      scores[i] += idf * norm;
    }
  }

  if (mode === "all") {
    for (let i = 0; i < N; i++) {
      const d = docs[i];
      if (!terms.every((term) => d.tf.has(term))) scores[i] = 0;
    }
  }
  return scores;
}

/**
 * Pick whole chunks within budget, ranked by BM25, returned in original order.
 * Mirrors upstream src/core/index/select.ts (whole chunks, equal score -> later
 * chunk first, an oversized chunk is skipped so smaller ones can still fit).
 */
export function selectChunks(chunks, intent, rankQuery, budget) {
  if (!Array.isArray(chunks) || chunks.length === 0) return { text: "", bytes: 0, picked: 0 };
  const texts = chunks.map((c) => c.text);
  const useAny = Boolean(rankQuery);
  let scores = rankTexts(texts, rankQuery || intent, useAny ? "any" : "all");
  if (scores.every((s) => s === 0)) {
    scores = rankTexts(texts, rankQuery || intent, "any");
  }
  const order = chunks.map((_, i) => i).sort(
    (a, b) => scores[b] - scores[a] || chunks[b].ord - chunks[a].ord,
  );
  const picked = [];
  let used = 0;
  for (const i of order) {
    const cost = chunks[i].bytes + (picked.length > 0 ? 1 : 0);
    if (used + cost > budget) continue;
    picked.push(chunks[i]);
    used += cost;
  }
  picked.sort((a, b) => a.ord - b.ord);
  const text = picked.map((c) => c.text).join("\n");
  return { text, bytes: picked.reduce((n, c) => n + c.bytes, 0), picked: picked.length };
}

export { tokenize as __tokenize };
