// Text chunker for Context Mode. Ported (text mode only) from mksglu/context-mode
// src/core/index/chunk.ts: normalize newlines, split on blank lines, then cut any
// block over the byte cap on a line boundary where possible and on a code point
// boundary otherwise. No byte of the input is rewritten.

function utf8Bytes(s) {
  return Buffer.byteLength(s, "utf8");
}

function normalize(text) {
  const lf = text.split("\r\n").join("\n");
  return lf.startsWith("\uFEFF") ? lf.slice(1) : lf;
}

// Runs of non-empty lines are blocks; blank lines separate blocks.
function lineBlocks(src) {
  const out = [];
  let start = -1;
  let end = -1;
  const close = () => {
    if (start >= 0) out.push({ start, end });
    start = -1;
    end = -1;
  };
  let pos = 0;
  while (pos <= src.length) {
    const nl = src.indexOf("\n", pos);
    const eol = nl < 0 ? src.length : nl;
    const line = src.slice(pos, eol);
    if (line.length === 0) {
      close();
    } else {
      if (start < 0) start = pos;
      end = eol;
    }
    pos = eol + 1;
  }
  close();
  return out;
}

// Largest prefix of src[start, end) fitting cap bytes without splitting a code point,
// preferring the last newline inside it so chunks stay line-aligned.
function cutSpan(src, start, end, cap) {
  const maxEnd = Math.min(end, start + cap);
  let sliceEnd = maxEnd;
  if (sliceEnd < end) {
    const code = src.charCodeAt(sliceEnd - 1);
    if (code >= 0xd800 && code <= 0xdbff) sliceEnd -= 1;
  }
  // Shrink until the UTF-8 byte length fits (multi-byte chars make char count != byte count).
  let text = src.slice(start, sliceEnd);
  while (utf8Bytes(text) > cap && sliceEnd > start) {
    sliceEnd -= 1;
    const code = src.charCodeAt(sliceEnd - 1);
    if (code >= 0xd800 && code <= 0xdbff) sliceEnd -= 1;
    text = src.slice(start, sliceEnd);
  }
  const nl = text.lastIndexOf("\n");
  if (nl >= 0 && sliceEnd < end) {
    const lineEnd = start + nl + 1;
    if (lineEnd > start) return { end: lineEnd, bytes: utf8Bytes(src.slice(start, lineEnd)) };
  }
  return { end: sliceEnd, bytes: utf8Bytes(text) };
}

export function chunkText(text, capBytes) {
  const src = normalize(text);
  if (!src) return [];
  const cap = Math.max(4, Math.floor(capBytes));
  const out = [];
  for (const block of lineBlocks(src)) {
    let start = block.start;
    while (start < block.end) {
      const remaining = src.slice(start, block.end);
      const bytes = utf8Bytes(remaining);
      if (bytes <= cap) {
        out.push({ ord: out.length, text: remaining, bytes });
        break;
      }
      const cut = cutSpan(src, start, block.end, cap);
      if (cut.end <= start) break; // safety: never loop forever
      out.push({ ord: out.length, text: src.slice(start, cut.end), bytes: cut.bytes });
      start = cut.end;
    }
  }
  return out;
}
