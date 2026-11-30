// Live PostgreSQL adapter test. Skipped unless PG_TEST_URL is set:
//   docker run -d --rm --name pg -e POSTGRES_PASSWORD=test -e POSTGRES_USER=test \
//     -e POSTGRES_DB=router_test -p 127.0.0.1:55432:5432 postgres:16-alpine
//   PG_TEST_URL=postgres://test:test@127.0.0.1:55432/router_test npx vitest run unit/postgres-live.test.js
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const url = process.env.PG_TEST_URL;

describe.skipIf(!url)("postgres adapter (live)", () => {
  let db;
  let adapter;
  let pgClient;

  beforeAll(async () => {
    process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "9router-pg-"));
    process.env.DATABASE_URL = url;
    // Start from an empty schema so reruns are deterministic.
    const pg = await import("pg");
    pgClient = new pg.Client({ connectionString: url });
    await pgClient.connect();
    await pgClient.query("DROP SCHEMA public CASCADE");
    await pgClient.query("CREATE SCHEMA public");

    vi.resetModules();
    db = await import("@/lib/db/index.js");
    await db.initDb();
    const { getAdapter } = await import("@/lib/db/driver.js");
    adapter = await getAdapter();
  });

  afterAll(async () => {
    await pgClient?.end();
  });

  it("uses the postgres driver and applies the full schema", async () => {
    expect(adapter.driver).toBe("postgres");
    const tables = adapter
      .all(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`)
      .map((r) => r.table_name)
      .sort();
    expect(tables).toEqual(
      ["_meta", "apikeys", "combos", "kv", "providerconnections", "providernodes", "proxypools", "requestdetails", "settings", "usagedaily", "usagehistory"],
    );
    // Identity column on usageHistory is generated, not required on insert.
    const cols = adapter.all(`PRAGMA table_info(usageHistory)`).map((r) => r.name);
    expect(cols).toContain("apiKeyId");
    expect(cols).toContain("combo");
  });

  it("round-trips config rows with camelCase fields", async () => {
    await db.updateSettings({ requireApiKey: false });
    expect((await db.getSettings()).requireApiKey).toBe(false);

    const key = await db.createApiKey("Live Key", "machine-1");
    const keys = await db.getApiKeys();
    expect(keys).toHaveLength(1);
    expect(keys[0].createdAt).toBeTruthy();
    expect(keys[0].key).toBe(key.key);

    await db.createCombo({ name: "live-combo", kind: "chat", models: ["a/b"] });
    expect((await db.getComboByName("live-combo")).name).toBe("live-combo");

    // INSERT OR REPLACE path (importDb / legacy JSON import).
    adapter.run(`INSERT OR REPLACE INTO kv(scope, key, value) VALUES('modelAliases', ?, ?)`, ["a", JSON.stringify({ m: "b" })]);
    adapter.run(`INSERT OR REPLACE INTO kv(scope, key, value) VALUES('modelAliases', ?, ?)`, ["a", JSON.stringify({ m: "c" })]);
    expect(await db.getModelAliases()).toEqual({ a: { m: "c" } });
  });

  it("records usage and request details with key + combo attribution", async () => {
    const created = await db.createApiKey("Usage Key", "machine-2");
    await db.saveRequestUsage({
      provider: "openai",
      model: "gpt-4",
      connectionId: "c1",
      apiKey: created.key,
      combo: "live-combo",
      tokens: { prompt_tokens: 10, completion_tokens: 5 },
      endpoint: "/v1/chat",
      status: "ok",
    });

    const stats = await db.getUsageStats("24h");
    expect(stats.totalRequests).toBe(1);
    const entry = Object.values(stats.byApiKey)[0];
    expect(entry.combo).toBe("live-combo");
    expect(entry.apiKeyMasked).toContain("***");
    expect(Object.values(stats.byCombo)[0].requests).toBe(1);

    await db.updateSettings({ enableObservability: true, observabilityBatchSize: 1 });
    await db.saveRequestDetail({
      id: "detail-1",
      provider: "openai",
      model: "gpt-4",
      status: "success",
      apiKey: created.key,
      combo: "live-combo",
      tokens: { prompt_tokens: 1 },
    });
    await new Promise((r) => setTimeout(r, 150));

    const details = await db.getRequestDetails({ combo: "live-combo" });
    expect(details.details.map((d) => d.id)).toContain("detail-1");

    // Daily rollup path (7d) reads usageDaily instead of usageHistory.
    const weekly = await db.getUsageStats("7d");
    expect(weekly.totalRequests).toBeGreaterThan(0);
    expect(Object.values(weekly.byApiKey).some((e) => e.combo === "live-combo")).toBe(true);
  });

  it("takes a JSON backup of the postgres schema", async () => {
    const { backupDbLite } = await import("@/lib/db/backup.js");
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "9router-pg-backup-"));
    const dest = backupDbLite(adapter, dir);
    const dump = JSON.parse(fs.readFileSync(dest, "utf8"));
    expect(Object.keys(dump)).toContain("apikeys");
    expect(Object.keys(dump)).not.toContain("requestdetails");
  });

  it("a second boot applies nothing and reports no schema drift", async () => {
    const { createPostgresAdapter } = await import("@/lib/db/adapters/postgresAdapter.js");
    const { runMigrationOnce } = await import("@/lib/db/migrate.js");
    const warnings = [];
    const originalWarn = console.warn;
    console.warn = (...args) => warnings.push(args.join(" "));
    try {
      const second = await createPostgresAdapter(url);
      await runMigrationOnce(second);
      second.close();
    } finally {
      console.warn = originalWarn;
    }
    expect(warnings.filter((w) => w.includes("[DB][sync]"))).toEqual([]);
    expect(warnings.filter((w) => w.includes("failed"))).toEqual([]);
  });

  it("rolls back a failed transaction", async () => {    const before = (await db.getApiKeys()).length;
    expect(() =>
      adapter.transaction(() => {
        adapter.run(`INSERT INTO combos(id, name, kind, models, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?)`, [
          "tx-rollback", "rollback-combo", "chat", "[]", "2026-01-01", "2026-01-01",
        ]);
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect((await db.getCombos()).some((c) => c.id === "tx-rollback")).toBe(false);
    expect((await db.getApiKeys()).length).toBe(before);
  });

  it("exports and re-imports the database", async () => {
    const dump = await db.exportDb();
    expect(dump.combos.length).toBeGreaterThan(0);
    expect(dump.apiKeys.length).toBeGreaterThan(0);
    const again = await db.importDb(dump);
    expect(again.combos.length).toBe(dump.combos.length);
  });
});
