// Context Mode request saver: finds large tool outputs in the final outbound body,
// stores them in the 9router DB (works on SQLite and Postgres drivers), and swaps
// the body text for the best-matching whole chunks plus a pointer to the stored
// source. Ported from mksglu/context-mode's PostToolUse replace path, adapted to
// run inside the router (no client hooks / MCP tools required).
//
// Fail-open: any error leaves the output untouched.

import crypto from "node:crypto";
import { chunkText } from "./chunk.js";
import { selectChunks } from "./rank.js";
import {
  CONTEXT_MODE_CHUNK_BYTES,
  CONTEXT_MODE_MAX_SOURCE_BYTES,
  CONTEXT_MODE_RETURN_BYTES,
  CONTEXT_MODE_TRIGGER_BYTES,
} from "./constants.js";
import { findContextSource, newSourceId, saveContextSource, sourceRef } from "./store.js";

const MARKER_PREFIX = "[9router context-mode]";
const MAX_PROMPT_CHARS = 2000;

function textOf(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && typeof part.text === "string") return part.text;
        if (part && typeof part === "object" && typeof part.content === "string") return part.content;
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function parseArgs(raw) {
  if (!raw) return {};
  if (typeof raw === "object") return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

const INTENT_KEYS = ["description", "command", "file_path", "path", "pattern", "url", "query"];

function intentOf(toolName, rawArgs) {
  const args = parseArgs(rawArgs);
  const bits = INTENT_KEYS.map((k) => args[k])
    .filter((v) => typeof v === "string" && v.trim())
    .slice(0, 2);
  if (bits.length) return bits.join(" ").slice(0, 300);
  return toolName || "tool";
}

/** Extract the last user prompt across supported wire formats. */
export function lastUserPrompt(body) {
  if (!body || typeof body !== "object") return "";
  const messages = Array.isArray(body.messages) ? body.messages : [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg || msg.role !== "user") continue;
    const text = textOf(msg.content).trim();
    if (text) return text.slice(0, MAX_PROMPT_CHARS);
  }
  if (Array.isArray(body.input)) {
    for (let i = body.input.length - 1; i >= 0; i--) {
      const item = body.input[i];
      if (!item || item.role !== "user") continue;
      const text = (typeof item.content === "string" ? item.content : textOf(item.content)).trim();
      if (text) return text.slice(0, MAX_PROMPT_CHARS);
    }
  }
  const state = body.conversationState;
  const current = state?.currentMessage?.userInputMessage;
  if (current) {
    const text = textOf(current.content).trim();
    if (text) return text.slice(0, MAX_PROMPT_CHARS);
  }
  return "";
}

/**
 * Collect mutable tool-output entries from the final body.
 * Entry: { text, set(text), toolName, intent }
 */
export function collectToolOutputs(body) {
  const entries = [];
  if (!body || typeof body !== "object") return entries;
  const calls = new Map();

  const addEntry = (rawText, apply, toolName, rawArgs) => {
    if (typeof rawText !== "string" || rawText.length === 0) return;
    entries.push({
      text: rawText,
      set: (next) => apply(next),
      toolName: toolName || null,
      intent: intentOf(toolName, rawArgs),
    });
  };

  // OpenAI chat + Claude messages (both live under body.messages).
  if (Array.isArray(body.messages)) {
    for (const msg of body.messages) {
      if (!msg || typeof msg !== "object") continue;
      if (msg.role === "assistant") {
        if (Array.isArray(msg.tool_calls)) {
          for (const tc of msg.tool_calls) {
            if (tc?.id) calls.set(tc.id, { name: tc.function?.name || tc.name, arguments: tc.function?.arguments });
          }
        }
        if (msg.function_call?.name) calls.set("function_call", { name: msg.function_call.name, arguments: msg.function_call.arguments });
        if (Array.isArray(msg.content)) {
          for (const block of msg.content) {
            if (block?.type === "tool_use" && block.id) calls.set(block.id, { name: block.name, arguments: block.input });
          }
        }
        continue;
      }
      if (msg.role === "tool") {
        const meta = calls.get(msg.tool_call_id) || (msg.name ? { name: msg.name } : calls.get("function_call")) || {};
        const toolName = msg.name || meta.name;
        if (typeof msg.content === "string") {
          addEntry(msg.content, (next) => { msg.content = next; }, toolName, meta.arguments);
        } else if (Array.isArray(msg.content)) {
          for (const part of msg.content) {
            if (part?.type === "text" && typeof part.text === "string") {
              addEntry(part.text, (next) => { part.text = next; }, toolName, meta.arguments);
            }
          }
        }
        continue;
      }
      if (Array.isArray(msg.content)) {
        for (const block of msg.content) {
          if (!block || block.type !== "tool_result") continue;
          const meta = calls.get(block.tool_use_id) || {};
          const toolName = meta.name || block.tool_use_id || "tool";
          if (typeof block.content === "string") {
            addEntry(block.content, (next) => { block.content = next; }, toolName, meta.arguments);
          } else if (Array.isArray(block.content)) {
            for (const part of block.content) {
              if (part?.type === "text" && typeof part.text === "string") {
                addEntry(part.text, (next) => { part.text = next; }, toolName, meta.arguments);
              }
            }
          }
        }
      }
    }
  }

  // OpenAI Responses API: body.input[] items.
  if (Array.isArray(body.input)) {
    const responseCalls = new Map();
    for (const item of body.input) {
      if (!item || typeof item !== "object") continue;
      if (item.type === "function_call" && item.call_id) {
        responseCalls.set(item.call_id, { name: item.name, arguments: item.arguments });
      }
    }
    for (const item of body.input) {
      if (!item || item.type !== "function_call_output") continue;
      const meta = responseCalls.get(item.call_id) || {};
      const toolName = meta.name || item.name || "function";
      if (typeof item.output === "string") {
        addEntry(item.output, (next) => { item.output = next; }, toolName, meta.arguments);
      } else if (Array.isArray(item.output)) {
        for (const part of item.output) {
          if (part && typeof part.text === "string") {
            addEntry(part.text, (next) => { part.text = next; }, toolName, meta.arguments);
          }
        }
      }
    }
  }

  // Kiro conversationState toolResults.
  const state = body.conversationState;
  if (state && typeof state === "object") {
    const toolCalls = new Map();
    const all = [...(Array.isArray(state.history) ? state.history : []), state.currentMessage].filter(Boolean);
    for (const msg of all) {
      const uses = msg.assistantResponseMessage?.toolUses;
      if (Array.isArray(uses)) {
        for (const use of uses) {
          if (use?.toolUseId) toolCalls.set(use.toolUseId, { name: use.name, arguments: use.input });
        }
      }
    }
    for (const msg of all) {
      const results = msg.userInputMessage?.userInputMessageContext?.toolResults;
      if (!Array.isArray(results)) continue;
      for (const tr of results) {
        const meta = toolCalls.get(tr?.toolUseId) || {};
        const toolName = meta.name || tr?.toolUseId || "tool";
        if (!Array.isArray(tr?.content)) continue;
        for (const part of tr.content) {
          if (part && typeof part.text === "string") {
            addEntry(part.text, (next) => { part.text = next; }, toolName, meta.arguments);
          }
        }
      }
    }
  }

  return entries;
}

function replaceBudget(overheadBytes) {
  return Math.max(0, CONTEXT_MODE_RETURN_BYTES - overheadBytes - 2);
}

/**
 * Apply Context Mode to one outbound body in place.
 * @returns {Promise<{replaced:number,bytesBefore:number,bytesAfter:number,saved:number}|null>}
 */
export async function applyContextMode(body, { scope = "local:anon" } = {}) {
  if (!body || typeof body !== "object") return null;
  const entries = collectToolOutputs(body);
  if (entries.length === 0) return null;

  const prompt = lastUserPrompt(body);
  let replaced = 0;
  let bytesBefore = 0;
  let bytesAfter = 0;

  for (const entry of entries) {
    try {
      if (entry.text.includes(MARKER_PREFIX)) continue;
      const size = Buffer.byteLength(entry.text, "utf8");
      if (size <= CONTEXT_MODE_TRIGGER_BYTES) continue;
      if (size > CONTEXT_MODE_MAX_SOURCE_BYTES) { bytesAfter += size; continue; }
      bytesBefore += size;

      const chunks = chunkText(entry.text, CONTEXT_MODE_CHUNK_BYTES);
      if (chunks.length === 0) {
        bytesAfter += size;
        continue;
      }

      const contentHash = crypto.createHash("sha256").update(entry.text).digest("hex").slice(0, 32);
      let source = await findContextSource({ scope, contentHash });
      const id = source?.id || newSourceId();
      const ref = sourceRef(id);

      const rankQuery = prompt ? `${entry.intent} ${prompt}` : undefined;
      // Reserve room for the pointer footer, then pick whole chunks within what is left.
      let budget = replaceBudget(140);
      let selected = selectChunks(chunks, entry.intent, rankQuery, budget);
      let replacement = "";
      for (let pass = 0; pass < 3; pass++) {
        const bodyText = selected.text;
        const preBytes = bodyText ? Buffer.byteLength(bodyText, "utf8") + 1 : 0;
        const footerGuess = `${MARKER_PREFIX} Cut, ${size} B to ${preBytes + 120} B; full output stored as source ${ref}.`;
        const returnedGuess = preBytes + Buffer.byteLength(footerGuess, "utf8");
        let footer = `${MARKER_PREFIX} Cut, ${size} B to ${returnedGuess} B; full output stored as source ${ref}.`;
        const totalGuess = preBytes + Buffer.byteLength(footer, "utf8");
        footer = `${MARKER_PREFIX} Cut, ${size} B to ${totalGuess} B; full output stored as source ${ref}.`;
        const total = preBytes + Buffer.byteLength(footer, "utf8");
        replacement = bodyText ? `${bodyText}\n${footer}` : footer;
        if (Buffer.byteLength(replacement, "utf8") <= CONTEXT_MODE_RETURN_BYTES) break;
        const over = Buffer.byteLength(replacement, "utf8") - CONTEXT_MODE_RETURN_BYTES;
        budget = Math.max(0, budget - over);
        selected = selectChunks(chunks, entry.intent, rankQuery, budget);
      }

      const replacementBytes = Buffer.byteLength(replacement, "utf8");
      if (replacementBytes >= size) {
        bytesAfter += size;
        continue;
      }
      if (!source) {
        source = await saveContextSource({
          id,
          scope,
          contentHash,
          label: entry.intent.slice(0, 200),
          tool: entry.toolName,
          text: entry.text,
          chunks,
          returnedBytes: replacementBytes,
        });
      }
      entry.set(replacement);
      replaced += 1;
      bytesAfter += replacementBytes;
    } catch (e) {
      // Fail-open: one bad output must not affect the request.
      console.warn("[ContextMode] replace failed:", e?.message || e);
    }
  }

  if (replaced === 0) return null;
  return { replaced, bytesBefore, bytesAfter, saved: Math.max(0, bytesBefore - bytesAfter) };
}

export { MARKER_PREFIX };
