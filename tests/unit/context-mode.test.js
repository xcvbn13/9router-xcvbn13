// Context Mode saver: chunking, BM25 selection, wire-format replacement, and
// persistence on the 9router DB adapter (temporary SQLite data dir).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

let tempDir;
let db;
let engine;
let constants;
let store;

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "9router-context-mode-"));
  process.env.DATA_DIR = tempDir;
  vi.resetModules();
  db = await import("@/lib/db/index.js");
  await db.initDb();
  engine = await import("@/lib/contextMode/engine.js");
  constants = await import("@/lib/contextMode/constants.js");
  store = await import("@/lib/contextMode/store.js");
});

afterAll(() => {
  delete process.env.DATA_DIR;
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
});

function bigOutput(needle) {
  const lines = [];
  for (let i = 0; i < 220; i++) lines.push(`line ${i}: routine build output ${"x".repeat(20)}`);
  lines.push(`ERROR 42: ${needle} failed in auth middleware`);
  return lines.join("\n");
}

describe("Context Mode", () => {
  it("chunks text within the byte cap without splitting multibyte characters", async () => {
    const { chunkText } = await import("@/lib/contextMode/chunk.js");
    const text = "baris satu é\n\n" + "汉字".repeat(300) + "\n\nlast block";
    const chunks = chunkText(text, 128);
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) expect(c.bytes).toBeLessThanOrEqual(128);
    expect(chunks.map((c) => c.text).join("\n")).toContain("last block");
  });

  it("ranks matching chunks with BM25", async () => {
    const { rankTexts } = await import("@/lib/contextMode/rank.js");
    const scores = rankTexts(
      ["unrelated log line", "ERROR 42 auth middleware crash", "another routine line"],
      "auth middleware",
      "any",
    );
    expect(scores[1]).toBeGreaterThan(0);
    expect(scores[0]).toBe(0);
  });

  it("replaces large OpenAI tool output and stores the full text", async () => {
    const out = bigOutput("token-refresh");
    const body = {
      messages: [
        { role: "user", content: "why did token-refresh fail?" },
        {
          role: "assistant",
          content: null,
          tool_calls: [{ id: "call_1", type: "function", function: { name: "Bash", arguments: JSON.stringify({ command: "npm test" }) } }],
        },
        { role: "tool", tool_call_id: "call_1", content: out },
      ],
    };
    const stats = await engine.applyContextMode(body, { scope: "key1:session1" });
    expect(stats.replaced).toBe(1);
    const next = body.messages[2].content;
    expect(Buffer.byteLength(next, "utf8")).toBeLessThanOrEqual(constants.CONTEXT_MODE_RETURN_BYTES);
    expect(next).toContain("ERROR 42: token-refresh failed");
    expect(next).toContain("[9router context-mode]");

    const stored = await store.getContextModeStats();
    expect(stored.sources).toBe(1);
    expect(stored.bytesTotal).toBe(Buffer.byteLength(out, "utf8"));
    expect(stored.bytesSaved).toBeGreaterThan(0);

    // Same output in the same scope reuses the stored source instead of duplicating it.
    const body2 = JSON.parse(JSON.stringify(body));
    body2.messages[2].content = out;
    await engine.applyContextMode(body2, { scope: "key1:session1" });
    expect((await store.getContextModeStats()).sources).toBe(1);
  });

  it("replaces large Claude tool_result blocks and leaves small ones alone", async () => {
    const out = bigOutput("session-cookie");
    const small = "short output";
    const body = {
      messages: [
        { role: "user", content: "debug session-cookie" },
        { role: "assistant", content: [{ type: "tool_use", id: "tu_1", name: "Read", input: { file_path: "cookie.js" } }, { type: "tool_use", id: "tu_2", name: "Read", input: { file_path: "small.js" } }] },
        {
          role: "user",
          content: [
            { type: "tool_result", tool_use_id: "tu_1", content: out },
            { type: "tool_result", tool_use_id: "tu_2", content: small },
          ],
        },
      ],
    };
    const stats = await engine.applyContextMode(body, { scope: "key1:session2" });
    expect(stats.replaced).toBe(1);
    expect(body.messages[2].content[0].content).toContain("session-cookie");
    expect(body.messages[2].content[0].content).toContain("[9router context-mode]");
    expect(body.messages[2].content[1].content).toBe(small);
  });

  it("replaces large OpenAI Responses function_call_output", async () => {
    const out = bigOutput("responses-needle");
    const body = {
      input: [
        { role: "user", content: "find responses-needle" },
        { type: "function_call", call_id: "call_r1", name: "shell", arguments: "{\"command\":\"grep\"}" },
        { type: "function_call_output", call_id: "call_r1", output: out },
      ],
    };
    const stats = await engine.applyContextMode(body, { scope: "key1:session3" });
    expect(stats.replaced).toBe(1);
    expect(body.input[2].output).toContain("responses-needle");
    expect(body.input[2].output).toContain("[9router context-mode]");
  });

  it("fail-open when body has no tool outputs", async () => {
    const body = { messages: [{ role: "user", content: "hello" }] };
    expect(await engine.applyContextMode(body, { scope: "x:y" })).toBeNull();
    expect(body.messages[0].content).toBe("hello");
  });
});
