export const WENYAN_LOCALES = ["zh-CN", "zh-TW"];

export const TUNNEL_BENEFITS = [
  { icon: "public", title: "Access Anywhere", desc: "Use your API from any network" },
  { icon: "group", title: "Share Endpoint", desc: "Share URL with team members" },
  { icon: "code", title: "Use in Cursor/Cline", desc: "Connect AI tools remotely" },
  { icon: "lock", title: "Encrypted", desc: "End-to-end TLS via Cloudflare" },
];

export const TUNNEL_PING_INTERVAL_MS = 2000;
export const TUNNEL_PING_MAX_MS = 300000;
export const STATUS_POLL_FAST_MS = 5000;
export const STATUS_POLL_SLOW_MS = 30000;
export const REACHABLE_MISS_THRESHOLD = 5;
export const CLIENT_PING_FAST_MS = 10000;
export const CLIENT_PING_SLOW_MS = 60000;
export const CLIENT_PING_TIMEOUT_MS = 5000;

export const CAVEMAN_LEVELS = [
  { id: "caveman", label: "Caveman", desc: "Smart caveman: answer first, fluff gone, every fact kept" },
  { id: "ultracave", label: "Ultracave", desc: "Fragments, each fact once, maximum compression" },
  { id: "megacave", label: "文言 Megacave", desc: "Classical Chinese, technical terms verbatim", wenyan: true },
];

export const PONYTAIL_LEVELS = [
  { id: "lite", label: "Lite", desc: "Build what was asked, name smaller option in one line" },
  { id: "full", label: "Full", desc: "Smallest complete change, default" },
  { id: "ultra", label: "Ultra", desc: "Also question the request, push back before building" },
];
