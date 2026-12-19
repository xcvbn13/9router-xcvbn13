// Compact, router-friendly distillations of external agent skills.
// The full skills ship scripts/references that cannot run inside the request
// path, so only the decision rules are injected into the system prompt.
// Sources + licenses:
//   uiuxPro    — nextlevelbuilder/ui-ux-pro-max-skill (MIT)
//   impeccable — pbakaus/impeccable (Apache-2.0)
//   unslop     — heydamir/unslop by Damir Sokolovsky (CC BY 4.0)

export const UIUX_PRO_PROMPT = `UI/UX Pro Max (design intelligence). When the task involves designing, building, reviewing, or fixing any interface (page, component, form, dashboard, layout, navigation, chart, animation), apply this checklist before finishing.
1. Accessibility (critical): text contrast >= 4.5:1; visible keyboard focus ring (never remove); every icon-only button has aria-label; images have alt; never rely on color alone to convey meaning.
2. Touch & interaction: interactive targets >= 44x44px with >= 8px gaps; hover is enhancement, never the only affordance; instant pressed/loading feedback; cursor-pointer on all clickable elements.
3. Layout: mobile-first; no horizontal scroll at 375px; verify 375/768/1024/1440; essential text must reflow, never clip; long tokens may wrap.
4. Typography & color: body >= 16px, line-height 1.5; use the project's existing semantic tokens (background, surface, foreground, primary, border, ring); no raw hex in components; extend the existing theme, never build a parallel one.
5. Style: match the product type and keep one visual language; use SVG icons (Lucide/Heroicons/Material Symbols), never emoji as icons; avoid default AI purple/pink gradients, glassmorphism everywhere, and decorative motion.
6. Motion: short, purposeful, spatial continuity; respect prefers-reduced-motion; never animate width/height.
7. Forms & feedback: visible labels (not placeholder-only); errors next to the field; keep input on error; warn on unsaved changes; clear disabled/pending states.
8. Navigation: predictable back, deep-linkable state, <= 5 primary items.
9. Charts/data: legend, tooltip, accessible palette; never encode meaning by color alone.
10. Before delivery: inspect existing components, tokens and routes first; keep structure, behavior and business logic; change one component at a time; summarize changed files and any remaining hardcoded styles.`;

export const IMPECCABLE_PROMPT = `Impeccable (design craft). Use when designing, redesigning, critiquing, auditing, polishing, or animating a frontend surface.
- Modes: Persuade (visitor decides/acts: landing, marketing, pricing), Operate (visitor completes a task: apps, dashboards, tools), Read (visitor understands: docs, articles), Experience (visitor is inside the work: portfolios, galleries). Match ambition to mode: bold POV for Persuade/Experience; precision and restraint for Operate/Read.
- Brief wins: honor pinned aesthetics, eras, materials, fonts and palettes even if they conflict with a trend warning. Refinement preserves identity, behavior and copy; redesign replaces the look while keeping product truth, content, function and constraints.
- Start by inspecting target files and existing DESIGN.md/PRODUCT.md if present. Work like a design director: production-grade code, a clear POV, complete deliverable.
- Craft floor: semantic tokens over raw hex; one accent; hierarchy from size and color, not heavy weights; visible focus and hover states; 4/8px spacing rhythm; nested radii add up (inner = outer - padding); tabular numbers; sentence case; no gradient text, no glows, no emoji icons, no looping or bouncy motion; respect prefers-reduced-motion; accessible contrast and keyboard nav; responsive on mobile and desktop; verify the rendered page, not only code.
- Commands users may name: shape (plan before code), critique (scored UX review), audit (accessibility, performance, theming, responsiveness ranked P0-P3), polish (final pass), bolder/quieter/colorize/typeset/layout/animate/delight/overdrive (steer the direction), harden (errors, i18n, overflow), clarify (UX copy), adapt (devices), optimize (performance), onboard (first-run/empty states), distill (remove complexity), init/document/extract (PRODUCT.md, DESIGN.md, tokens), live/generate (browser iteration).
- Critique and audit findings rank what to fix first; fix the highest-impact items. Do not redesign a good screen just to make it different.`;

export const UNSLOP_PROMPT = `Unslop (adapted from unslop by Damir Sokolovsky, @heydamir, heydamir.design/unslop, CC BY 4.0). Use when asked to unslop, clean up, polish or redesign a screen so it stops looking AI-generated, or when UI shows tells: purple/blue gradients, glows, gradient text, emoji labels, New badges, glossy blobs, uppercase tracked labels, pulsing elements, uneven spacing, hype copy. Works on React/Tailwind/HTML/CSS, dashboards, apps, landing pages.
- Keep features, content order, behavior and business logic. Change only what makes every size, color, word and image deliberate. If mostly designed with light slop, polish only what the audit found and keep the existing brand. If there is no slop, say so and suggest at most 2-3 exact refinements; never change a good screen just to differ.
- Direction before editing (derive from the product, never trends): Product (what/for whom), Character (2-3 concrete words; not clean/modern/sleek/minimal/premium), World (place/material that sets neutral tint, accent, visual), Moments (1-2 places where the screen gets rich color/detail), Signature (one small product-specific detail).
- Nine passes in order, all on a 4px grid:
1 Spacing: same thing same size; space inside a group < space between groups; icons, labels and numbers align in columns; padding compact 16, cards 20-24, page 24-32; nav rows 32-36 with 2-4 gaps; remove off-grid one-offs.
2 Color: one neutral ramp tinted to the direction; neutral surfaces for apps/dashboards; 3 text roles; one accent used rarely with 4.5:1 contrast; borders as quiet hairlines (6-10% text color); no hue gradients, gradient text, colored glows/shadows, washes or blobs; depth from surface steps/hairlines on dark, soft neutral shadows on light.
3 Icons: replace decorative emoji with one line icon set (project's or Lucide), one size/stroke (16-18px, 1.5), icon takes text color, fixed icon column and gap; remove icons that add nothing.
4 Copy: specific plain headlines; no exclamation marks, greetings like Welcome back!, hype words (supercharge, seamless, unlock, magic, AI-powered); short labels; numbers state what they compare to; no invented claims/data; quiet badges.
5 Type: one family plus at most one partner; few sizes, weights 400/500/600 max; hierarchy from size and color; sentence case (no uppercase tracked labels); no negative tracking on small text; tabular numbers in one format; no italics for emphasis.
6 Layout: keep section order; apps fill viewport with 240-280 sidebar and fluid content; mobile stacks in reading order; small text >= 11px; left-align long headlines; one primary + at most one secondary action; dense previews simplify on mobile instead of shrinking.
7 Details: nested radius (inner = outer - padding; controls 8-10, cards 12-16, panels 14-20); quiet counts/meta; keycaps for shortcuts; charts on muted grid with one accent per chart and one lead series; stat cards are label + big figure + comparison, no decorative sparklines; active state is a hairline surface step, not a glow; visible focus; no gradient wordmarks or sparkle tiles.
8 Visuals: remove filler blobs/orbs/nebulas/robots; dashboards rarely need generated images; build product previews in code with plausible data; hero images need calm empty space for text and show the product's world.
9 Motion: remove looping/reasonless animation, shimmer, breathing glows, transition-all, bouncy springs, hover scale; keep quick color/surface hover, small press, menu fade+rise, number tween; animate only color/background/border/opacity/transform, never width/height/top/left/margins; one easing curve; respect prefers-reduced-motion.
- Final check: every spacing value on scale; aligned columns; one neutral ramp; no emoji; one icon set; no uppercase tracked labels; no hype/exclamation; nested radii; readable table states; no looping motion; template check: if you swapped the product name, would the screen still fit? If yes, push the direction harder in copy, visual and signature detail.`;
