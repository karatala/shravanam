import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { strokeChecked, strokeRange, type StrokeRow } from "../src/marker-stroke";

const rows: StrokeRow[] = [{ kind: "chapter", id: "c1" }, { kind: "marker", id: "m1" }, { kind: "marker", id: "m2" }, { kind: "chapter", id: "c2" }, { kind: "marker", id: "m3" }];
const source = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");

describe("selection stroke over the markers list", () => {
  test("a stroke takes the rows between its first row and the row under the finger, chapters too, in both directions", () => {
    expect(strokeRange(rows, rows[1]!, rows[4]!).map(row => row.id)).toEqual(["m1", "m2", "c2", "m3"]);
    expect(strokeRange(rows, rows[3]!, rows[0]!).map(row => row.id)).toEqual(["c1", "m1", "m2", "c2"]);
    expect(strokeRange(rows, rows[2]!, rows[2]!).map(row => row.id)).toEqual(["m2"]);
    // A chapter and a marker with the same id are different rows.
    expect(strokeRange(rows, { kind: "marker", id: "c1" }, rows[2]!)).toEqual([]);
  });

  test("the rows of the stroke get its value and the other rows keep their state from before the stroke", () => {
    expect(strokeChecked(["m3"], ["m1", "m2"], true)).toEqual(["m3", "m1", "m2"]);
    expect(strokeChecked(["m1", "m2", "m3"], ["m1", "m2"], false)).toEqual(["m3"]);
    // Going back over fewer rows gives the rows that the finger left their old state again.
    expect(strokeChecked(["m3"], ["m1"], true)).toEqual(["m3", "m1"]);
  });

  test("chapter rows start a stroke, a hold that starts the selection goes on as a stroke, and a stroke does not scroll the page", () => {
    const timeline = source("PlaybackTimeline.svelte");
    expect(timeline).toContain('class="chapter-row"');
    expect(timeline).toMatch(/data-chapter-id=\{chapter\.id\}[^\n]*onpointerdown=\{strokeDown\}/);
    expect(timeline).toMatch(/data-marker-id=\{marker\.id\}[\s\S]{0,1500}onpointerdown=\{strokeDown\}/);
    expect(timeline).toContain('querySelectorAll<HTMLElement>("[data-marker-id], [data-chapter-id]")');
    expect(timeline).toContain("beginStroke(pointerId, row, x, y, true)");
    expect(timeline).toContain('addEventListener("touchmove", strokeTouchMove, { passive: false })');
  });
});

describe("Player rows and motion", () => {
  test("the edit row of Markers keeps the Select and filter row under it", () => {
    const timeline = source("PlaybackTimeline.svelte");
    const stack = timeline.slice(timeline.indexOf('class="tools-stack"'));
    expect(stack.indexOf('class="marker-tools edit-tools"')).toBeLessThan(stack.indexOf("<UiFilterSegments"));
    expect(timeline).not.toContain("{:else if allMarks.length || chapters.length || onpaste}");
  });

  test("a short tab still lets the phone player become compact", () => {
    expect(source("PlayerStage.svelte")).toMatch(/details-body:not\(\.off\)[^\n]*min-height: calc\(var\(--app-viewport-height, 100dvh\)[^\n]*var\(--dock-height, 0px\) \/ 2/);
    expect(source("Player.svelte")).toContain("style:--dock-height={`${dockHeight}px`}");
  });

  test("the motions use one duration, only transform and opacity, and stop with reduced motion", () => {
    const theme = source("theme.css");
    expect(theme).toContain("--app-motion: 160ms;");
    expect(theme).toMatch(/prefers-reduced-motion: reduce\)[^\n]*--app-motion: 0ms/);
    expect(theme).toMatch(/@keyframes app-appear \{ from \{ opacity: 0; transform: translateY\(-4px\); \} to \{ opacity: 1; transform: none; \} \}/);
    const motion = source("expand-motion.ts");
    expect(motion).toContain("export const motionMs = 160;");
    for (const name of ["rowIn", "rowOut", "appearAgain", "popIcon"]) expect(motion).toMatch(new RegExp(`export function ${name}[\\s\\S]{0,200}reducedMotion\\(\\)`));
    expect(source("ActionRow.svelte")).toContain("animation: app-appear var(--app-motion) var(--app-motion-ease)");
  });
});
