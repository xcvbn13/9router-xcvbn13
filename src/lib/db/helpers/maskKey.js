// API keys must never be persisted in plaintext (usage tables are included in
// DB backups/exports). Keep the tail: keys sharing a machine-id prefix (team
// keys) must not collide.
export function maskApiKey(key) {
  if (!key || typeof key !== "string") return null;
  const trimmed = key.trim();
  if (!trimmed) return null;
  if (trimmed.includes("***")) return trimmed;
  if (trimmed.length <= 12) return trimmed.charAt(0) + "***";
  return trimmed.slice(0, 8) + "***" + trimmed.slice(-4);
}
