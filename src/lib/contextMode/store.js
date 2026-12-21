// Context Mode persistence on the 9router DB adapter (SQLite drivers and
// Postgres through the same DDL). Tables are declared in src/lib/db/schema.js.

import crypto from "node:crypto";
import { getAdapter } from "../db/driver.js";
import { CONTEXT_MODE_MAX_SOURCES } from "./constants.js";

function shortRef(id) {
  return `s${String(id).replace(/-/g, "").slice(0, 10)}`;
}

export function newSourceId() {
  return crypto.randomUUID();
}

export function sourceRef(id) {
  return shortRef(id);
}

export async function findContextSource({ scope, contentHash }) {
  const db = await getAdapter();
  const row = db.get(
    `SELECT id FROM contextModeSources WHERE scope = ? AND contentHash = ? ORDER BY createdAt DESC LIMIT 1`,
    [scope, contentHash],
  );
  return row ? { id: row.id, ref: shortRef(row.id) } : null;
}

/**
 * Store one tool output (source row + chunks) and return its short reference.
 * The full text stays in the 9router DB; only the selected excerpt goes upstream.
 */
export async function saveContextSource({ id, scope, contentHash, label, tool, text, chunks, returnedBytes }) {
  const db = await getAdapter();
  const now = new Date().toISOString();
  const bytesTotal = Buffer.byteLength(text, "utf8");
  db.transaction(() => {
    db.run(
      `INSERT INTO contextModeSources(id, scope, contentHash, label, tool, bytesTotal, returnedBytes, chunkCount, createdAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, scope, contentHash || null, label || null, tool || null, bytesTotal, returnedBytes || 0, chunks.length, now],
    );
    for (const c of chunks) {
      db.run(
        `INSERT INTO contextModeChunks(id, sourceId, ord, body) VALUES(?, ?, ?, ?)`,
        [crypto.randomUUID(), id, c.ord, c.text],
      );
    }
  });
  await pruneContextSources(db);
  return shortRef(id);
}

async function pruneContextSources(db) {
  try {
    const countRow = db.get(`SELECT COUNT(*) AS c FROM contextModeSources`);
    const excess = Number(countRow?.c || 0) - CONTEXT_MODE_MAX_SOURCES;
    if (excess <= 0) return;
    const old = db.all(`SELECT id FROM contextModeSources ORDER BY createdAt ASC LIMIT ?`, [excess]);
    if (!old.length) return;
    db.transaction(() => {
      for (const row of old) {
        db.run(`DELETE FROM contextModeChunks WHERE sourceId = ?`, [row.id]);
        db.run(`DELETE FROM contextModeSources WHERE id = ?`, [row.id]);
      }
    });
  } catch (e) {
    console.warn("[ContextMode] prune failed:", e.message);
  }
}

export async function getContextModeStats() {
  const db = await getAdapter();
  const row = db.get(
    `SELECT COUNT(*) AS sources, COALESCE(SUM(bytesTotal), 0) AS bytesTotal, COALESCE(SUM(returnedBytes), 0) AS returnedBytes FROM contextModeSources`,
  ) || {};
  const sources = Number(row.sources || 0);
  const bytesTotal = Number(row.bytesTotal || 0);
  const returnedBytes = Number(row.returnedBytes || 0);
  return {
    sources,
    bytesTotal,
    returnedBytes,
    bytesSaved: Math.max(0, bytesTotal - returnedBytes),
  };
}
