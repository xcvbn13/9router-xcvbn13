// Lifecycle for the built-in Headroom proxy: options derived from, running
// check, and single-flight auto-start. The bundled Docker image ships headroom-ai
// so enabling Token Saver -> Headroom is enough; no external URL/deploy.
import { DEFAULT_HEADROOM_URL, isLoopbackHeadroomUrl, probeProxyRunning } from "./detect.js";
import { startHeadroomProxy, getManagedPid } from "./process.js";

export function parseHeadroomPort(url = DEFAULT_HEADROOM_URL) {
  try {
    const port = parseInt(new URL(url).port, 10);
    if (port > 0 && port < 65536) return port;
  } catch { /* fall through */ }
  return 8787;
}

export function headroomOptionsFromSettings(settings = {}) {
  return {
    port: parseHeadroomPort(),
    codeAware: settings.headroomCodeAware === true,
    kompress: settings.headroomKompress !== false,
    mode: settings.headroomMode || "cache",
    savingsProfile: settings.headroomSavingsProfile || "coding",
    targetRatio: settings.headroomTargetRatio ?? "",
  };
}

let startPromise = null;

export async function ensureHeadroomStarted(settings = {}) {
  if (!isLoopbackHeadroomUrl(DEFAULT_HEADROOM_URL)) {
    const err = new Error("External Headroom proxies must be started outside 9Router");
    err.code = "EXTERNAL_PROXY";
    throw err;
  }
  if (startPromise) return startPromise;
  if (getManagedPid() || await probeProxyRunning(DEFAULT_HEADROOM_URL)) {
    return { alreadyRunning: true, pid: getManagedPid() };
  }
  startPromise = startHeadroomProxy(headroomOptionsFromSettings(settings))
    .finally(() => { startPromise = null; });
  return startPromise;
}
