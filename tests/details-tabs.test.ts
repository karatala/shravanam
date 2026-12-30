import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { chooseDetailsTab, detailsCountText, detailsPanelViews, detailsTabForView, detailsTabIds, detailsTabNames, linkedParts, readMarkerFilter, saveMarkerFilter, type DetailsOption } from "../src/details-tabs";

const options: DetailsOption[] = [
  { value: "marks", count: 3, empty: false }, { value: "text", count: 0, empty: true }, { value: "about", empty: false },
];

test("the last chosen tab opens, an empty one gives the first tab with content", () => {
  expect(chooseDetailsTab("about", options)).toBe("about");
  expect(chooseDetailsTab("text", options)).toBe("marks");
  expect(chooseDetailsTab("text", options.map(option => ({ ...option, empty: true })))).toBe("text");
  expect(chooseDetailsTab("text", [])).toBeUndefined();
});

test("a count shows nothing for zero and 99+ above 99", () => {
  expect(detailsCountText(0)).toBe("");
  expect(detailsCountText(undefined)).toBe("");
  expect(detailsCountText(7)).toBe("7");
  expect(detailsCountText(120)).toBe("99+");
});

test("a text gives links and times that seek, other numbers stay text", () => {
  expect(linkedParts("Intro 1:05 and https://example.com/a?b=1. Then 1:02:03")).toEqual([
    { kind: "text", text: "Intro " }, { kind: "time", text: "1:05", time: 65 }, { kind: "text", text: " and " },
    { kind: "link", text: "https://example.com/a?b=1", url: "https://example.com/a?b=1" }, { kind: "text", text: ". Then " }, { kind: "time", text: "1:02:03", time: 3723 },
  ]);
  expect(linkedParts("score 3:75 and 10:00", 300)).toEqual([{ kind: "text", text: "score 3:75 and 10:00" }]);
});

test("the marker filter of the details row keeps a part of the kinds, every kind is an empty choice", () => {
  const values = new Map<string, string>();
  const storage = { getItem: (name: string) => values.get(name) ?? null, setItem: (name: string, value: string) => { values.set(name, value); }, removeItem: (name: string) => { values.delete(name); } };
  expect(readMarkerFilter(storage)).toEqual([]);
  expect(saveMarkerFilter(["chapter", "bookmark", "unknown"], storage)).toEqual(["bookmark", "chapter"]);
  expect(readMarkerFilter(storage)).toEqual(["bookmark", "chapter"]);
  expect(saveMarkerFilter(["bookmark", "ab", "chapter", "sleep", "signal", "pause", "rewind"], storage)).toEqual([]);
  expect(values.size).toBe(0);
});

test("five tabs in order, Description instead of About, the Note after it, and FX for the effects", () => {
  expect([...detailsTabIds]).toEqual(["marks", "text", "about", "note", "fx"]);
  expect(detailsTabNames.note).toEqual(["Note", "Заметка"]);
  expect(detailsTabNames.about).toEqual(["Description", "Описание"]);
  expect(detailsPanelViews.fx).toBe("effects");
  expect(detailsTabForView("effects")).toBe("fx");
});

test("the recording page replaces the Editor: tabs, common More, Play this recording, no Editor timeline and no Editor button", () => {
  const player = readFileSync(new URL("../src/Player.svelte", import.meta.url), "utf8");
  const heading = readFileSync(new URL("../src/RecordingHeading.svelte", import.meta.url), "utf8");
  expect(player).toContain("<RecordingHeading ");
  expect(heading).toContain("recordingOptions");
  expect(heading).toContain("Играть эту запись");
  expect(player).toContain("ownMarks");
  const panel = readFileSync(new URL("../src/LibraryPanel.svelte", import.meta.url), "utf8");
  expect(panel).not.toContain("EditorTimeline");
  // The Markers tab has no More menu: its actions are in the edit mode (owner choice of 2026-12-29, menu 3).
  expect(panel).toContain("export function markEditActions");
  expect(panel).not.toContain("Previous chapter");
  expect(panel).not.toContain("Open in the Editor");
});

test("a materials view opens the tab that holds it", () => {
  expect(detailsTabForView("subtitles")).toBe("text");
  expect(detailsTabForView("bookmarks")).toBe("marks");
  expect(detailsTabForView("chapters")).toBe("marks");
  expect(detailsTabForView("description")).toBe("about");
  expect(detailsTabForView("notes")).toBe("note");
});

test("option 3: three text tabs under the player, the colored filter only on the Markers tab, the queue only beside the title", () => {
  const stage = readFileSync(new URL("../src/PlayerStage.svelte", import.meta.url), "utf8");
  expect(stage).toContain("<DetailsTabsBar");
  expect(stage).not.toContain("DetailsRow");
  const timeline = readFileSync(new URL("../src/PlaybackTimeline.svelte", import.meta.url), "utf8");
  expect(timeline).toContain("<UiFilterSegments");
  const player = readFileSync(new URL("../src/Player.svelte", import.meta.url), "utf8");
  expect(player).not.toContain("add(\"queue\"");
});

test("the recording details tabs are a plain group whose chosen tab has a bottom line, and the line is opt-in (owner request of 2026-12-28)", () => {
  const bar = readFileSync("src/DetailsTabsBar.svelte", "utf8");
  expect(bar).toContain('appearance="plain" hover="color" indicator="line"');
  for (const file of ["vendor/shared/packages/ui/src/UiSegmentedGroup.svelte", "node_modules/@karatala/ui/src/UiSegmentedGroup.svelte"]) {
    const group = readFileSync(file, "utf8");
    // Only the class of the prop turns the line on, so other groups do not change.
    expect(group).toContain('${indicator === "line" ? "is-indicator-line" : ""}');
    expect(group).toMatch(/\.is-plain\.is-indicator-line > :global\([^)]*\[aria-pressed="true"\]\) \{ background-image: linear-gradient\(var\(--karatala-color-accent\)/);
  }
});
