import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { stripCells, stripLayers } from "../src/timeline-strip";
import type { SleepTimelineMarker } from "../src/sleep";

const mark = (id: string, kind: SleepTimelineMarker["kind"], time: number): SleepTimelineMarker => ({ id, kind, time, createdAt: 1 });
const all = ["sleep", "bookmark", "chapter", "ab", "pause", "rewind"] as const;

// Slider 3 of the Player (owner choice of 2026-12-29): one strip of cells, colored lower parts by marker kind.
describe("Player strip", () => {
  test("a cell takes the most important kind, also ahead of the current place", () => {
    const cells = stripCells(10, 100, 15, [mark("p", "pause", 52), mark("s", "signal", 55), mark("b", "bookmark", 91)], [{ time: 30 }], all);
    expect(cells.map(cell => cell.kind)).toEqual([null, null, null, "chapter", null, "sleep", null, null, null, "bookmark"]);
    expect(cells.map(cell => cell.passed)).toEqual([true, true, false, false, false, false, false, false, false, false]);
  });

  test("kinds that the filter hides do not color a cell", () => {
    const cells = stripCells(4, 40, 0, [mark("p", "pause", 5), mark("b", "bookmark", 25)], [], ["bookmark"]);
    expect(cells.map(cell => cell.kind)).toEqual([null, null, "bookmark", null]);
  });

  test("a chapter, a bookmark and a small kind in one cell are all drawn, high to low", () => {
    const [cell] = stripCells(1, 10, 0, [mark("r", "rewind", 2), mark("a", "ab", 3), mark("b", "bookmark", 4)], [{ time: 1 }], all);
    expect(stripLayers(cell!)).toEqual({ chapter: true, bookmark: true, small: "ab" });
  });

  test("a cell is saved when its middle is inside a saved part of the file", () => {
    const cells = stripCells(4, 40, 0, [], [], all, [[0, 0.2], [0.7, 1]]);
    expect(cells.map(cell => cell.saved)).toEqual([true, false, false, true]);
  });

  test("an unknown or empty length gives no cells", () => {
    expect(stripCells(60, 0, 0, [], [], all)).toEqual([]);
    expect(stripCells(60, Number.NaN, 0, [], [], all)).toEqual([]);
  });
});

describe("Player page sources", () => {
  const player = readFileSync(new URL("../src/Player.svelte", import.meta.url), "utf8");
  test("the collapse gesture moves the whole player section, not only the cover", () => {
    const section = player.slice(player.indexOf('<section data-ui-owner="Player" data-notice-page="player"'), player.indexOf(">", player.indexOf('<section data-ui-owner="Player" data-notice-page="player"')));
    expect(section).toContain("style:transform={coverShift");
    expect(player).toContain("@media (prefers-reduced-motion: reduce)");
  });
  test("the compact player really gets lower in one motion, without scroll anchoring, so no empty place stays under the buttons", () => {
    expect(player).not.toContain("--dock-reserve");
    expect(player).toContain(".player { overflow-anchor: none; }");
    expect(player).toContain("void tick().then(() => { heightMotion(dock, from); appearAgain(dock, 0); });");
    expect(player).toContain("compactStrip={compactDock}");
  });
  test("without a cover the player is full at the top, becomes compact after a short scroll, and the header takes the collapse gesture", () => {
    expect(player).toContain("const lead = Math.max(compactLead, playerSection?.querySelector<HTMLElement>(\".recording-art\")?.offsetHeight ?? 0)");
    expect(player).toContain("(compactDock ? scrolled > lead - 24 : room > lead + dockHeight / 2 + 16 && scrolled > lead + 8)");
    expect(player).toContain("use:coverSwipeArea={headerSwipe}");
  });
  test("the demo library is only in a development build", () => {
    const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
    expect(main).toContain('if (process.env.NODE_ENV !== "production" && demoName === "app") (await import("./demo-app-host")).installDemoHost();');
  });
  test("the embedded details panel follows the tab of the Player in both directions", () => {
    const panel = readFileSync(new URL("../src/LibraryPanel.svelte", import.meta.url), "utf8");
    expect(panel).toContain("if (embedded && wanted && wanted !== shown) untrack(() => selectView(wanted));");
  });
  // The recording page showed "Markers 4" with an empty list (2026-12-29): it was opened from a saved note, text or bookmark, and the focus of that record moved the panel to the Note, Description or Bookmarks view while the tab stayed Markers.
  test("a focused record does not change the view of the embedded panel", () => {
    const panel = readFileSync(new URL("../src/LibraryPanel.svelte", import.meta.url), "utf8");
    const focus = panel.slice(panel.indexOf("const record = records.find(item => item.id === focusedRecordId);"), panel.indexOf("requestAnimationFrame(() => {", panel.indexOf("const record = records.find(item => item.id === focusedRecordId);")));
    expect(focus).toContain("if (!embedded) view =");
    expect(focus).toContain("} else if (embedded) { /* The parent chose the tab. */ }");
    expect(focus.indexOf("else if (embedded)")).toBeLessThan(focus.indexOf('view = "note"'));
  });
});

// Slider 3: a press or a drag that ends on the strip snaps to a near bookmark; the keyboard does not snap.
test("pointer seeks snap to bookmarks and keyboard seeks do not", () => {
  const timeline = readFileSync(new URL("../src/TimelineStrip.svelte", import.meta.url), "utf8");
  expect(timeline).toContain("onseek(pointer ? snapToBookmark(value) : value)");
  expect(timeline).toContain("onkeydowncapture={() => { seekByPointer = false; }}");
});

// Button groups (owner request of 2026-12-29): the player groups are shared segment groups in the pill shape, and no player file paints an "on" button with its own color.
test("player button groups use the shared pill group and the theme accent for an on button", () => {
  const source = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");
  const player = source("PlayerControls.svelte"), group = readFileSync(new URL("../vendor/shared/packages/ui/src/UiSegmentedGroup.svelte", import.meta.url), "utf8");
  expect(player.match(/<UiSegmentedGroup[^>]*shape="pill"[^>]*hover="color"/g)?.length).toBe(3);
  expect(player).not.toMatch(/\.row-side \{[^}]*background/);
  expect(group).toContain('shape === "pill" ? "is-pill" : ""');
  // Only the shared rule colors a pressed button: no local rule gives a pressed or active button a background.
  for (const name of ["Player.svelte", "PlayerControls.svelte", "PlayerButton.svelte", "PlaybackModes.svelte", "MiniPlayer.svelte", "MiniPlayerCompact.svelte"]) expect(source(name)).not.toMatch(/(\.is-active|aria-pressed="true"\])[^{,]*\)?\s*\{[^}]*background\s*:(?!\s*(?:transparent|none))/);
  // The strip draws the rounded top of each colored part.
  expect(source("TimelineStrip.svelte")).toMatch(/\.mark \{[^}]*border-radius: 1\.5px/);
});

// Owner note of 2026-12-29: chapters have check boxes in selection mode, every check box stands in one left column and shows one square without a button fill.
test("chapters are selectable and check boxes are bare marks in one column", () => {
  const timeline = readFileSync(new URL("../src/PlaybackTimeline.svelte", import.meta.url), "utf8");
  expect(timeline).toContain('<MarkerRow class="chapter-row" data-chapter-id={chapter.id} selecting={chapterSelecting}');
  expect(timeline).toContain("if (chapterIds.length && removeChapters) await removeChapters(chapterIds);");
  expect(timeline).toContain(".marker-cards.indent :global(.marker-row.selecting:not(.chapter-row)) { padding-inline-start: var(--app-space-1); }");
  const row = readFileSync(new URL("../src/MarkerRow.svelte", import.meta.url), "utf8");
  expect(row).toContain('<UiCheckboxButton compact appearance="mark"');
  const player = readFileSync(new URL("../src/Player.svelte", import.meta.url), "utf8");
  expect(player).toContain("ondeletechapters={marks.removeChapters}");
});
