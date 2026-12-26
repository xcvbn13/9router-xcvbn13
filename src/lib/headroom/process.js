import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { DATA_DIR } from "@/lib/dataDir.js";
import { findHeadroomBinary, findPython310, HEADROOM_COMPRESSION_EXTRAS, EXTRA_MARKERS, getInstalledHeadroomExtras } from "./detect.js";

const HEADROOM_DIR = path.join(DATA_DIR, "headroom");
const PID_FILE = path.join(HEADROOM_DIR, "proxy.pid");
const LOG_FILE = path.join(HEADROOM_DIR, "proxy.log");
const INSTALL_LOG_FILE = path.join(HEADROOM_DIR, "install.log");
const DEFAULT_PORT = 8787;
const STARTUP_TIMEOUT_MS = 8000;

function ensureDir() {
  if (!fs.existsSync(HEADROOM_DIR)) fs.mkdirSync(HEADROOM_DIR, { recursive: true });
}

function readPid() {
  try {
    if (fs.existsSync(PID_FILE)) return parseInt(fs.readFileSync(PID_FILE, "utf8"), 10);
  } catch { /* ignore */ }
  return null;
}

function writePid(pid) {
  ensureDir();
  fs.writeFileSync(PID_FILE, String(pid));
}

function clearPid() {
  try { if (fs.existsSync(PID_FILE)) fs.unlinkSync(PID_FILE); } catch { /* ignore */ }
}

function clearPidIf(pid) {
  try {
    if (parseInt(fs.readFileSync(PID_FILE, "utf8"), 10) === pid) fs.unlinkSync(PID_FILE);
  } catch { /* ignore */ }
}

function closeFdQuietly(fd) {
  try { fs.closeSync(fd); } catch { /* already closed */ }
}

// process.kill throws if pid is dead — use this to probe.
export function isPidAlive(pid) {
  if (!pid || typeof pid !== "number") return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

export function getManagedPid() {
  const pid = readPid();
  if (!pid || !isPidAlive(pid)) return null;
  // PID files survive container restarts and pid reuse; on Linux confirm the
  // process is actually headroom before treating it as our managed child.
  try {
    const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").toLowerCase();
    if (cmdline && !cmdline.includes("headroom")) return null;
  } catch { /* non-Linux: fall back to liveness only */ }
  return pid;
}

export const HEADROOM_MODES = ["cache", "token"];
export const HEADROOM_SAVINGS_PROFILES = ["coding", "balanced", "agent-90", "general"];

// Built-in Headroom proxy flags. Upstream reads some knobs from env; mode and
// target ratio are CLI flags, savings profile is env-only.
export function buildHeadroomProxyArgs({ codeAware = false, kompress = true, mode, targetRatio } = {}) {
  const args = [];
  if (HEADROOM_MODES.includes(mode)) args.push("--mode", mode);
  const ratio = targetRatio === "" || targetRatio == null ? NaN : Number(targetRatio);
  if (Number.isFinite(ratio) && ratio > 0 && ratio < 1) args.push("--target-ratio", String(ratio));
  if (codeAware) args.push("--code-aware");
  if (kompress === false) args.push("--disable-kompress");
  return args;
}

export function buildHeadroomProxyEnv({ savingsProfile } = {}) {
  return HEADROOM_SAVINGS_PROFILES.includes(savingsProfile)
    ? { HEADROOM_SAVINGS_PROFILE: savingsProfile }
    : {};
}

export async function startHeadroomProxy({ port = DEFAULT_PORT, codeAware = false, kompress = true, mode = "cache", savingsProfile = "coding", targetRatio = "" } = {}) {
  const safePort = Number(port) > 0 && Number(port) < 65536 ? Number(port) : DEFAULT_PORT;
  const binary = findHeadroomBinary();
  if (!binary) {
    const err = new Error("Headroom CLI not installed");
    err.code = "NOT_INSTALLED";
    throw err;
  }

  const existing = getManagedPid();
  if (existing) return { pid: existing, alreadyRunning: true };

  ensureDir();
  // spawn stdio requires fd numbers, not WriteStream objects.
  const outFd = fs.openSync(LOG_FILE, "a");

  const args = ["proxy", "--port", String(safePort), ...buildHeadroomProxyArgs({ codeAware, kompress, mode, targetRatio })];
  const child = spawn(binary, args, {
    stdio: ["ignore", outFd, outFd],
    detached: true,
    windowsHide: true,
    env: { ...process.env, ...buildHeadroomProxyEnv({ savingsProfile }) },
  });

  if (!child.pid) {
    closeFdQuietly(outFd);
    const err = new Error("Failed to spawn headroom proxy");
    err.code = "SPAWN_FAILED";
    throw err;
  }

  // Parent fd is only needed for spawn(); the child has its own dup after
  // fork. Close exactly once here — closing again in the exit handler or after
  // startup raised EBADF and crashed the Next process.
  closeFdQuietly(outFd);
  child.unref();
  writePid(child.pid);

  // Wait until the process either stays alive briefly (success) or exits fast (failure).
  await new Promise((resolve, reject) => {
    const startupTimer = setTimeout(() => {
      if (isPidAlive(child.pid)) resolve();
      else {
        clearPidIf(child.pid);
        reject(new Error("headroom proxy exited during startup — see proxy.log"));
      }
    }, STARTUP_TIMEOUT_MS);

    child.once("error", (err) => {
      clearTimeout(startupTimer);
      clearPidIf(child.pid);
      reject(err);
    });

    child.once("exit", (code, signal) => {
      clearTimeout(startupTimer);
      clearPidIf(child.pid);
      const e = new Error(`headroom proxy exited early (code=${code}, signal=${signal}) — see proxy.log`);
      e.code = "EARLY_EXIT";
      reject(e);
    });
  });

  return { pid: child.pid, alreadyRunning: false };
}

export function stopHeadroomProxy() {
  const pid = getManagedPid();
  if (!pid) return { stopped: false, reason: "not_running" };
  try {
    process.kill(pid, "SIGTERM");
    // Give it a moment, then force if still alive.
    setTimeout(() => {
      if (isPidAlive(pid)) {
        try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ }
      }
    }, 2000);
    clearPid();
    return { stopped: true, pid };
  } catch (e) {
    clearPid();
    const err = new Error(`Failed to stop headroom proxy: ${e.message}`);
    err.code = "STOP_FAILED";
    throw err;
  }
}

// Stop the managed proxy (if any), wait for the pid to die, then start again
// with the given flags. Used when toggling active extras that require a restart.
export async function restartHeadroomProxy(opts = {}) {
  const pid = getManagedPid();
  if (pid) {
    try { process.kill(pid, "SIGTERM"); } catch { /* already gone */ }
    // Wait up to ~3s for graceful exit, force-kill if still alive.
    for (let i = 0; i < 30 && isPidAlive(pid); i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    if (isPidAlive(pid)) {
      try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ }
      await new Promise((r) => setTimeout(r, 300));
    }
    clearPid();
  }
  return startHeadroomProxy(opts);
}

export function getHeadroomLogTail(maxLines = 200) {
  try {
    if (!fs.existsSync(LOG_FILE)) return "";
    const content = fs.readFileSync(LOG_FILE, "utf8");
    const lines = content.split(/\r?\n/).filter(Boolean);
    return lines.slice(-maxLines).join("\n");
  } catch { return ""; }
}

// Run one pip command as the headroom venv python, appending its output to
// headroom/install.log for live polling. Parent fd is closed exactly once.
function runHeadroomPip(py, args, { truncate = true } = {}) {
  ensureDir();
  const outFd = fs.openSync(INSTALL_LOG_FILE, truncate ? "w" : "a");
  const child = spawn(py, ["-m", "pip", ...args], {
    stdio: ["ignore", outFd, outFd],
    windowsHide: true,
    env: { ...process.env, PIP_NO_INPUT: "1", PIP_DISABLE_PIP_VERSION_CHECK: "1" },
  });
  if (!child.pid) {
    closeFdQuietly(outFd);
    return Promise.reject(new Error("Failed to spawn pip"));
  }
  closeFdQuietly(outFd);
  return new Promise((resolve, reject) => {
    child.once("error", (e) => reject(e));
    child.once("exit", (code) => {
      if (code === 0) resolve();
      else {
        const err = new Error(`pip exited with code=${code} — see headroom/install.log`);
        err.code = "INSTALL_FAILED";
        reject(err);
      }
    });
  });
}

// Install (or upgrade) headroom-ai with the requested compression extras.
// `extras` is a whitelist from HEADROOM_COMPRESSION_EXTRAS — anything else
// is rejected to keep the install surface predictable. Always installs the
// `proxy` base + whatever extras the user picked, regardless of what is
// already present.
export async function installHeadroomExtras(extras = []) {
  const requested = Array.isArray(extras) ? extras.filter((e) => HEADROOM_COMPRESSION_EXTRAS.includes(e)) : [];
  const py = findPython310();
  if (!py) {
    const err = new Error("Python >= 3.10 not found");
    err.code = "NO_PYTHON";
    throw err;
  }
  if (!findHeadroomBinary()) {
    const err = new Error("headroom-ai not installed (run `pip install headroom-ai[proxy]` first)");
    err.code = "NOT_INSTALLED";
    throw err;
  }
  // pip install string is built from a closed set (HEADROOM_COMPRESSION_EXTRAS),
  // so it cannot be poisoned by caller input — the comma-list is a fixed
  // ['proxy', ...requested]. No shell interpolation.
  const extrasList = ["proxy", ...requested].join(",");
  const spec = `headroom-ai[${extrasList}]`;

  // [ml] on Linux pulls torch; PyPI's Linux torch drags the multi-GB CUDA
  // stack. Install the CPU wheel first from PyTorch's CPU index (satisfies
  // headroom's torch>= pin), so the main install below keeps it instead of
  // downloading CUDA/cuDNN/nccl.
  if (requested.includes("ml") && process.platform === "linux") {
    await runHeadroomPip(py, [
      "install",
      "--no-cache-dir",
      "--upgrade",
      "--index-url", "https://download.pytorch.org/whl/cpu",
      "torch",
    ], { truncate: true });
    await runHeadroomPip(py, ["install", "--no-cache-dir", "--upgrade", spec], { truncate: false });
  } else {
    await runHeadroomPip(py, ["install", "--no-cache-dir", "--upgrade", spec], { truncate: true });
  }

  const status = getInstalledHeadroomExtras(py);
  return { success: true, code: 0, spec, extras: requested, ...status };
}

// Uninstall the marker packages that back a single extra (e.g. `ml` → torch,
// huggingface-hub). `headroom-ai` base and the `proxy` extra are never removed.
export async function uninstallHeadroomExtras(extras = []) {
  const requested = Array.isArray(extras) ? extras.filter((e) => HEADROOM_COMPRESSION_EXTRAS.includes(e)) : [];
  const py = findPython310();
  if (!py) {
    const err = new Error("Python >= 3.10 not found");
    err.code = "NO_PYTHON";
    throw err;
  }
  const pkgs = [...new Set(requested.flatMap((e) => EXTRA_MARKERS[e] || []))];
  if (pkgs.length === 0) {
    const err = new Error("No valid extras to remove");
    err.code = "INVALID_EXTRAS";
    throw err;
  }
  try {
    await runHeadroomPip(py, ["uninstall", "-y", ...pkgs], { truncate: true });
  } catch (err) {
    err.code = "UNINSTALL_FAILED";
    throw err;
  }
  const status = getInstalledHeadroomExtras(py);
  return { success: true, code: 0, removed: pkgs, extras: requested, ...status };
}

// Read the tail of the install/uninstall log for live progress in the UI.
export function getInstallLogTail(maxLines = 15) {
  try {
    if (!fs.existsSync(INSTALL_LOG_FILE)) return "";
    const lines = fs.readFileSync(INSTALL_LOG_FILE, "utf8").split(/\r?\n/).filter(Boolean);
    return lines.slice(-maxLines).join("\n");
  } catch { return ""; }
}
