// Usage attribution: masked API-key storage, apiKeyId mapping, combo rollup,
// and the one-time plaintext-key scrub.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";

let tempDir;
let db;
let adapter;

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "9router-attribution-"));
  process.env.DATA_DIR = tempDir;
  vi.resetModules();
  db = await import("@/lib/db/index.js");
  await db.initDb();
  const { getAdapter } = await import("@/lib/db/driver.js");
  adapter = await getAdapter();
});

beforeEach(() => {
  adapter.run(`DELETE FROM usageHistory`);
  adapter.run(`DELETE FROM usageDaily`);
  adapter.run(`DELETE FROM apiKeys`);
});

afterAll(() => {
  delete process.env.DATA_DIR;
  delete process.env.ENABLE_REQUEST_LOGS;
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("usage attribution", () => {
  it("stores only the masked key plus apiKeyId, and names it in stats", async () => {
    const created = await db.createApiKey("Team Key", "machine-1");

    await db.saveRequestUsage({
      provider: "openai",
      model: "gpt-4",
      connectionId: "c1",
      apiKey: created.key,
      tokens: { prompt_tokens: 10, completion_tokens: 5 },
      endpoint: "/v1/chat",
      status: "ok",
    });

    const row = adapter.get(`SELECT apiKey, apiKeyId FROM usageHistory LIMIT 1`);
    expect(row.apiKey).not.toBe(created.key);
    expect(row.apiKey).toContain("***");
    expect(row.apiKeyId).toBe(created.id);

    const stats = await db.getUsageStats("24h");
    const entry = Object.values(stats.byApiKey)[0];
    expect(entry.apiKeyId).toBe(created.id);
    expect(entry.keyName).toBe("Team Key");
    expect(entry.apiKeyMasked).toContain("***");
  });

  it("rolls combo usage up per combo and member model", async () => {
    await db.saveRequestUsage({
      provider: "anthropic",
      model: "claude-3",
      combo: "my-combo",
      tokens: { prompt_tokens: 7, completion_tokens: 3 },
      status: "ok",
    });
    await db.saveRequestUsage({
      provider: "openai",
      model: "gpt-4",
      combo: "my-combo",
      tokens: { prompt_tokens: 5, completion_tokens: 2 },
      status: "error",
    });

    const stats = await db.getUsageStats("24h");
    const combos = Object.values(stats.byCombo);
    expect(combos).toHaveLength(2);
    expect(combos.reduce((n, c) => n + c.requests, 0)).toBe(2);
    expect(combos.every((c) => c.combo === "my-combo")).toBe(true);
    expect(stats.byStatus.ok).toBe(1);
    expect(stats.byStatus.error).toBe(1);
    expect(stats.errorRequests).toBe(1);
    expect(stats.successRequests).toBe(1);
  });

  it("scrub helper masks plaintext history and daily buckets, idempotently", async () => {
    const rawKey = "sk-machine-deadbeef-9999";
    adapter.run(
      `INSERT INTO usageHistory(timestamp, provider, model, apiKey, status, tokens) VALUES(?, ?, ?, ?, ?, ?)`,
      [new Date().toISOString(), "openai", "gpt-4", rawKey, "ok", "{}"]
    );
    adapter.run(`INSERT INTO usageDaily(dateKey, data) VALUES(?, ?)`, [
      "2020-01-01",
      JSON.stringify({
        requests: 1,
        byApiKey: {
          [`${rawKey}|gpt-4|openai`]: {
            requests: 1, promptTokens: 1, completionTokens: 1, cachedTokens: 0, cost: 0,
            apiKey: rawKey, rawModel: "gpt-4", provider: "openai",
          },
        },
      }),
    ]);

    const { scrubUsageKeys } = await import("@/lib/db/helpers/scrubUsageKeys.js");
    scrubUsageKeys(adapter);
    scrubUsageKeys(adapter); // idempotent

    const hist = adapter.get(`SELECT apiKey FROM usageHistory LIMIT 1`);
    expect(hist.apiKey).not.toBe(rawKey);
    expect(hist.apiKey).toContain("***");

    const day = JSON.parse(adapter.get(`SELECT data FROM usageDaily WHERE dateKey = '2020-01-01'`).data);
    const keys = Object.keys(day.byApiKey);
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toContain(rawKey);
    expect(keys[0]).toContain("***");
    expect(day.byApiKey[keys[0]].apiKey).toBeUndefined();
  });

  it("observability is on by default and ENABLE_REQUEST_LOGS does not disable it", async () => {
    process.env.ENABLE_REQUEST_LOGS = "false";
    const enabled = await db.isObservabilityEnabled();
    expect(enabled).toBe(true);
  });
});
