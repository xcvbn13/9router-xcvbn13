// Context Mode sizes adapted from mksglu/context-mode (src/core/contracts/constants.ts).
// Upstream replaces >4 KB tool output with 48 B chunks inside a 96 B return budget
// because the client exposes ctx_search. 9router runs at the proxy boundary and the
// stored text is not model-callable, so the return budget is larger: parse the
// original output into small chunks, then keep the best-matching chunks up to this
// budget and point at the source stored in the 9router database.
export const CONTEXT_MODE_TRIGGER_BYTES = 4096;
export const CONTEXT_MODE_CHUNK_BYTES = 512;
export const CONTEXT_MODE_RETURN_BYTES = 1024;
export const CONTEXT_MODE_MAX_SOURCES = 2000;
export const CONTEXT_MODE_MAX_SOURCE_BYTES = 4 * 1024 * 1024;
