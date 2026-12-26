import { describe, it, expect } from "vitest";
import { buildHeadroomProxyArgs, buildHeadroomProxyEnv } from "../../src/lib/headroom/process.js";
import { parseHeadroomPort, headroomOptionsFromSettings } from "../../src/lib/headroom/lifecycle.js";

describe("built-in Headroom config", () => {
  it("builds proxy CLI flags from Token Saver settings", () => {
    expect(buildHeadroomProxyArgs({ mode: "cache" })).toEqual(["--mode", "cache"]);
    expect(buildHeadroomProxyArgs({
      mode: "token",
      targetRatio: "0.4",
      codeAware: true,
      kompress: false,
    })).toEqual(["--mode", "token", "--target-ratio", "0.4", "--code-aware", "--disable-kompress"]);
    // Invalid mode / ratio are ignored instead of being passed through.
    expect(buildHeadroomProxyArgs({ mode: "bogus", targetRatio: "2" })).toEqual([]);
    expect(buildHeadroomProxyArgs({ targetRatio: "" })).toEqual([]);
  });

  it("maps savings profile to Headroom env", () => {
    expect(buildHeadroomProxyEnv({ savingsProfile: "agent-90" })).toEqual({ HEADROOM_SAVINGS_PROFILE: "agent-90" });
    expect(buildHeadroomProxyEnv({ savingsProfile: "bogus" })).toEqual({});
  });

  it("derives process options from saved settings", () => {
    const opts = headroomOptionsFromSettings({
      headroomCodeAware: true,
      headroomKompress: false,
      headroomMode: "token",
      headroomSavingsProfile: "balanced",
      headroomTargetRatio: "0.5",
    });
    expect(opts).toMatchObject({
      codeAware: true,
      kompress: false,
      mode: "token",
      savingsProfile: "balanced",
      targetRatio: "0.5",
    });
    expect(opts.port).toBeGreaterThan(0);
    expect(parseHeadroomPort("http://127.0.0.1:9911")).toBe(9911);
  });
});
