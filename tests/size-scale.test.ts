import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";

// The size scale of src/theme.css: every raw size in the interface styles must be one of its steps. Use the scale variables for text, spacing and corners, and size="small" | "medium" | "large" for shared controls.
const root = join(import.meta.dir, "..", "src");
// Short list of exceptions: the timeline and the activity strip, the mini players and the player button row (layouts chosen by the owner), covers and avatars, progress bars and the card design mockup page.
const exceptionFiles = /^(PlaybackTimeline|TimelineTicks|ActivityHeatmap|EditorTimeline|MiniPlayer|MiniPlayerCompact|CardsDemo)\.svelte$|^theme\.css$/;
const exceptionSelectors = /seek|transport|control-row|listening-ring|ring-|cover|artwork|recording-art|avatar|progress|preview-play|nav-tabs|nav-strip|page-nav/;
const spacing = new Set([0, 1, 2, 4, 8, 12, 16]);
const controlSizes = new Set([0, 1, 2, 14, 16, 20, 22, 26, 28, 32, 40, 42, 44]);

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? sourceFiles(join(directory, entry.name)) : /\.(svelte|css)$/.test(entry.name) ? [join(directory, entry.name)] : []);
}
function styles(file: string): string[] {
  const text = readFileSync(file, "utf8");
  return file.endsWith(".css") ? [text] : [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(match => match[1] ?? "");
}
function pixels(value: string): number[] {
  // A size multiplied by the player mockup factor keeps the mockup proportions; it is not a raw size.
  const plain = value.replace(/calc\([^()]*var\(--(app-mockup-scale|m)\)[^()]*\)/g, "");
  return [...plain.matchAll(/(\d+(?:\.\d+)?)px/g)].map(match => Number(match[1]));
}
function problem(property: string, value: string): string | undefined {
  if (property === "font-size") return pixels(value).length ? "use --ui-font-small, --ui-font-normal, --ui-font-heading, --ui-font-title or --app-font-badge" : undefined;
  if (property === "font-weight") return /^\d+$/.test(value.trim()) && !["400", "600"].includes(value.trim()) ? "use 400 or 600" : undefined;
  if (/^(gap|row-gap|column-gap|padding(-[a-z-]+)?|margin(-[a-z-]+)?)$/.test(property)) return pixels(value).some(number => !spacing.has(number)) ? "use --app-space-half, --app-space-1 ... --app-space-4" : undefined;
  if (/^border(-[a-z]+)*-radius$/.test(property)) return pixels(value).some(number => number !== 0 && number < 99) ? "use --app-radius-control, --app-radius-panel, 50% or 999px" : undefined;
  if (/^(height|min-height|width|min-width|flex-basis)$/.test(property)) return pixels(value).some(number => number < 48 && !controlSizes.has(number)) ? "use a control, icon or row step (22, 26, 32; 14, 16, 20; 28, 44; Play 42 or 32; touch 40)" : undefined;
  return undefined;
}

test("interface styles use only the size scale", () => {
  const found: string[] = [];
  for (const file of sourceFiles(root)) {
    if (exceptionFiles.test(basename(file))) continue;
    for (const css of styles(file)) {
      for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selector = (rule[1] ?? "").replace(/\/\*[\s\S]*?\*\//g, "").trim().replace(/\s+/g, " ");
        if (selector.startsWith("@") || exceptionSelectors.test(selector)) continue;
        for (const declaration of (rule[2] ?? "").matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)) {
          const property = declaration[1] ?? "", value = declaration[2] ?? "";
          const reason = problem(property, value);
          if (reason) found.push(`${relative(root, file)}: ${selector} { ${property}: ${value.trim()} } - ${reason}`);
        }
      }
    }
  }
  expect(found).toEqual([]);
});
