import { describe, it, expect } from "vitest";
import {
  CAVEMAN_LEVELS,
  CAVEMAN_PROMPTS,
  normalizeCavemanLevel,
} from "../../open-sse/rtk/cavemanPrompts.js";
import { injectCaveman } from "../../open-sse/rtk/caveman.js";
import { FORMATS } from "../../open-sse/translator/formats.js";

const MODES = Object.values(CAVEMAN_LEVELS);

describe("Caveman prompts (upstream v5.1.0)", () => {
  it("exposes the three upstream skills", () => {
    expect(MODES).toEqual(["caveman", "ultracave", "megacave"]);
    for (const mode of MODES) {
      expect(typeof CAVEMAN_PROMPTS[mode]).toBe("string");
      expect(CAVEMAN_PROMPTS[mode]).toContain(`CAVEMAN MODE ACTIVE — mode: ${mode}`);
      expect(CAVEMAN_PROMPTS[mode]).toContain(`# ${mode}`);
    }
  });

  it("keeps upstream SKILL.md bodies", () => {
    expect(CAVEMAN_PROMPTS.caveman).toContain("Caveman is a voice, not broken grammar.");
    expect(CAVEMAN_PROMPTS.caveman).toContain("### 1. Answer first");
    expect(CAVEMAN_PROMPTS.caveman).toContain("Never drop not/never/no/only/except.");
    expect(CAVEMAN_PROMPTS.ultracave).toContain("Ultracave is caveman with the grammar stripped. Payload only.");
    expect(CAVEMAN_PROMPTS.ultracave).toContain("### 1. Fragments");
    expect(CAVEMAN_PROMPTS.megacave).toContain("Megacave is caveman in Classical Chinese.");
    expect(CAVEMAN_PROMPTS.megacave).toContain("### 1. Classical register");
  });

  it("maps legacy six-level ids like upstream LEGACY_MODES", () => {
    expect(normalizeCavemanLevel("lite")).toBe("caveman");
    expect(normalizeCavemanLevel("full")).toBe("caveman");
    expect(normalizeCavemanLevel("ultra")).toBe("ultracave");
    expect(normalizeCavemanLevel("wenyan")).toBe("megacave");
    expect(normalizeCavemanLevel("wenyan-lite")).toBe("megacave");
    expect(normalizeCavemanLevel("wenyan-full")).toBe("megacave");
    expect(normalizeCavemanLevel("wenyan-ultra")).toBe("megacave");
    expect(normalizeCavemanLevel("unknown")).toBeNull();
  });

  it("injects legacy level ids through the alias map", () => {
    const body = { messages: [{ role: "system", content: "base" }] };
    injectCaveman(body, FORMATS.OPENAI, "full");
    expect(body.messages[0].content).toContain("CAVEMAN MODE ACTIVE — mode: caveman");
    expect(body.messages[0].content).toContain("Respond terse like smart caveman.");
  });

  it("no mode uses Unicode arrow shorthand", () => {
    for (const mode of MODES) expect(CAVEMAN_PROMPTS[mode]).not.toContain("→");
  });
});
