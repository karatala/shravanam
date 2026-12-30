import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Hover rule (owner decision of 2026-12-28): a button with a surface never glows, only its surface changes; an icon without a surface glows white (its text color), never in the accent; a segment has no rise and no glow.
// These are source checks. The live check of every button is the hover sweep in the browser (see src/AGENTS.md); bun has no CSS cascade.
const sources = readdirSync("src", { recursive: true }).map(String).filter(name => name.endsWith(".svelte")).map(name => ({ name, text: readFileSync(join("src", name), "utf8") }));

test("an icon without a surface keeps the text color on hover, so its glow is white and not the accent", () => {
  expect(readFileSync("src/theme.css", "utf8")).toMatch(/--ui-hover-text-color:\s*var\(--karatala-color-text\)/);
  for (const file of ["vendor/shared/packages/ui-rachana/src/button-base.css", "node_modules/@karatala/ui-rachana/src/button-base.css"]) {
    const hoverRule = readFileSync(file, "utf8").split("\n").find(line => line.includes(".ui-button:not(.is-filled, .color-picker-form *):hover"))!;
    expect(hoverRule).toContain("var(--ui-hover-text-color, var(--karatala-color-focus))");
  }
});

test("a button that gets a surface when it is pressed does not glow on hover", () => {
  const pressedSurface = /\.ui-button[^{}]*(\[aria-pressed="true"\]|\.is-active)[^{}]*\)?\s*\{[^}]*background:(?!\s*(?:transparent|none))\s*[^;}]+/;
  for (const { name, text } of sources) {
    const style = text.split("<style>")[1] ?? "";
    if (!pressedSurface.test(style)) continue;
    expect({ name, hoverWithoutGlow: /(\[aria-pressed="true"\]|\.is-active)[^{}]*:hover[^{}]*\{[^}]*filter:\s*none/.test(style) }).toEqual({ name, hoverWithoutGlow: true });
  }
});

test("every segment group keeps its segments in place on hover", () => {
  for (const { name, text } of sources) for (const tag of text.match(/<(UiSegmentedGroup|UiSegmentedControl|UiZoomSelect)\b[^>]*>/g) ?? []) expect({ name, tag, color: tag.includes('hover="color"') }).toEqual({ name, tag, color: true });
});
