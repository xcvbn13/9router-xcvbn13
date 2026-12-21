import crypto from "node:crypto";

// Isolate stored context per caller (hash of API key, never the key itself) and
// per conversation session id (from resolveSessionIdentity).
export function buildContextModeScope(apiKey, sessionId) {
  const keyPart = apiKey
    ? crypto.createHash("sha256").update(String(apiKey)).digest("hex").slice(0, 12)
    : "local";
  const session = typeof sessionId === "string" && sessionId.trim() ? sessionId.trim().slice(0, 200) : "anon";
  return `${keyPart}:${session}`;
}
