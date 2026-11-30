// Replace plaintext API keys persisted by older builds with their masked form.
// usageHistory.apiKey and usageDaily.data.byApiKey stored the raw key; both are
// included in DB backups/exports, so scrub them wherever they can appear.
// Idempotent: maskApiKey leaves an already-masked value untouched.
import { parseJson, stringifyJson } from "./jsonCol.js";
import { maskApiKey } from "./maskKey.js";

const COUNTERS = ["requests", "promptTokens", "completionTokens", "cachedTokens", "cost"];

export function scrubUsageKeys(db) {
  const histRows = db.all(`SELECT id, apiKey FROM usageHistory WHERE apiKey IS NOT NULL`);
  for (const r of histRows) {
    const masked = maskApiKey(r.apiKey);
    if (masked !== r.apiKey) db.run(`UPDATE usageHistory SET apiKey = ? WHERE id = ?`, [masked, r.id]);
  }

  const dayRows = db.all(`SELECT dateKey, data FROM usageDaily`);
  for (const d of dayRows) {
    const day = parseJson(d.data, {});
    const byApiKey = day.byApiKey;
    if (!byApiKey || typeof byApiKey !== "object") continue;

    const next = {};
    for (const [bucketKey, v] of Object.entries(byApiKey)) {
      if (!v || typeof v !== "object") continue;
      // Already scrubbed / new-format bucket (apiKeyMasked, no raw key):
      // keep it untouched so re-running the scrub stays a no-op.
      if (!v.apiKey) { next[bucketKey] = v; continue; }
      const masked = maskApiKey(v.apiKey) || "local-no-key";
      const rawModel = v.rawModel || bucketKey.split("|")[1] || "";
      const provider = v.provider || bucketKey.split("|")[2] || "unknown";
      const combo = v.combo || "";
      const nextKey = `${masked}|${combo}|${rawModel}|${provider}`;
      const { apiKey, ...rest } = v;
      if (!next[nextKey]) next[nextKey] = { ...rest, rawModel, provider };
      else {
        for (const c of COUNTERS) next[nextKey][c] = (next[nextKey][c] || 0) + (v[c] || 0);
      }
    }
    day.byApiKey = next;
    db.run(`UPDATE usageDaily SET data = ? WHERE dateKey = ?`, [stringifyJson(day), d.dateKey]);
  }
}
