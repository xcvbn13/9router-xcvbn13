// Skill prompt injector: appends an enabled skill's system prompt to the
// final request body. Fail-open through injectSystemPrompt (never throws).

import { injectSystemPrompt } from "./systemInject.js";
import { UIUX_PRO_PROMPT, IMPECCABLE_PROMPT, UNSLOP_PROMPT } from "./skillPrompts.js";

export const SKILL_PROMPTS = {
  uiuxPro: UIUX_PRO_PROMPT,
  impeccable: IMPECCABLE_PROMPT,
  unslop: UNSLOP_PROMPT,
};

export function injectSkill(body, format, id) {
  const prompt = SKILL_PROMPTS[id];
  if (prompt) injectSystemPrompt(body, format, prompt);
}
