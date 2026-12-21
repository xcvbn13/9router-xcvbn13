// One-time carry-over from the SQLite file into PostgreSQL.
//
// Switching DATABASE_URL on must not force users to re-add every provider
// connection / API key. Config rows are copied once; usage + observability
// tables are deliberately skipped (they are is the bulk of the file and were
// the "invalid old data" users wanted gone).
import fs from "node:fs";
import { DATA_FILE } from "../paths.js";
import { TABLES } from "../schema.js";
import { getMetaSync, setMetaSync } from "./metaStore.js";

const SKIP_TABLES = new Set(["_meta", "usageHistory", "usageDaily", "requestDetails", "contextModeSources", "contextModeChunks"]);

export async function bootstrapPgFromSqlite(adapter) {
  if (getMetaSync(adapter, "pgBootstrapDone", null)) return;

  let src = null;
  try {
    if (fs.existsSync(DATA_FILE)) {
      const sqlite = await import("node:sqlite");
      src = new sqlite.DatabaseSync(DATA_FILE);
    }
  } catch (err) {
    console.warn(`[DB][pg] sqlite bootstrap skipped: ${err.message}`);
  }

  let copied = 0;
  if (src) {
    const tables = Object.entries(TABLES).filter(([name]) => !SKIP_TABLES.has(name));
    adapter.transaction(() => {
      for (const [table, def] of tables) {
        let rows = [];
        try {
          rows = src.prepare(`SELECT * FROM ${table}`).all();
        } catch {
          continue;
        }
        if (!rows.length) continue;
        const cols = Object.keys(def.columns);
        const sql = `INSERT INTO ${table}(${cols.join(",")}) VALUES(${cols.map(() => "?").join(",")}) ON CONFLICT DO NOTHING`;
        for (const row of rows) adapter.run(sql, cols.map((c) => row[c] ?? null));
        copied += rows.length;
      }
      setMetaSync(adapter, "pgBootstrapDone", new Date().toISOString());
    });
    try { src.close(); } catch {}
  } else {
    setMetaSync(adapter, "pgBootstrapDone", new Date().toISOString());
  }

  if (copied) console.log(`[DB][pg] copied ${copied} config rows from ${DATA_FILE}`);
}
