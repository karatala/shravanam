import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import type { Library } from "../src/library";
import { savedItemGroups } from "../src/saved-items";

/** Owner notes of 2026-12-28: one way to start editing, a shorter player More menu, and the place of the notes search. */
describe("recording details actions", () => {
  test("the title pencil is the one edit switch: no round pencil and no edit item in the More menus", async () => {
    const panel = await readFile("src/LibraryPanel.svelte", "utf8");
    expect(panel).not.toContain('text("Edit subtitles", "Править субтитры")');
    expect(panel).not.toContain('text("Edit description", "Править описание")');
    const player = await readFile("src/Player.svelte", "utf8");
    // The details tabs have no More menu (owner notes of 2026-12-29): the actions of a tab are in its row above the content.
    expect(player).not.toContain("detailsMenuItems");
    expect(await readFile("src/LibraryPanel.svelte", "utf8")).not.toContain("export function menuItems");
    // The pencil sits at the right of the title in the Player and on the recording page (owner note of 2026-12-29), not on the cover.
    const heading = await readFile("src/RecordingHeading.svelte", "utf8");
    expect(heading).toContain('<span class="recording-cover"');
    for (const page of [player, heading]) expect(page.match(/class="edit-toggle"/g)?.length).toBe(1);
    expect(player).not.toContain("cover-editor-button");
  });

  test("the player More menu has no Library and no Customize buttons items", async () => {
    const player = await readFile("src/Player.svelte", "utf8");
    const more = player.slice(player.indexOf("function intakeActions()"), player.indexOf("const modeSupported"));
    expect(more).not.toContain('"Library", "Библиотека"');
    expect(more).not.toContain("Customize buttons");
  });

  test("the recording details have no search over all notes: the Library search does it", async () => {
    const panel = await readFile("src/LibraryPanel.svelte", "utf8");
    expect(panel).not.toContain("All notes and search");
    expect(panel).not.toContain("Search all notes");
    expect(panel).not.toContain("noteSearchOpen");
    // Other versions of a note or a description show only when the exchange kept one (2026-12-28).
    expect(panel).toContain("hidden={!versionsShown}");
  });

  test("the Library search finds the text of notes in every recording", () => {
    const library = { version: 1, records: [
      { id: "media-a", kind: "media", updatedAt: 1, value: { title: "First", sourceId: null, file: null } },
      { id: "media-b", kind: "media", updatedAt: 1, value: { title: "Second", sourceId: null, file: null } },
      { id: "note-a", kind: "note", updatedAt: 2, value: { targetId: "media-a", time: 30, text: "An elephant with a long trunk" } },
      { id: "note-b", kind: "note", updatedAt: 3, value: { targetId: "media-b", time: null, text: "Another elephant" } },
      { id: "note-c", kind: "note", updatedAt: 4, value: { targetId: "media-b", time: null, text: "Unrelated" } },
    ] } as unknown as Library;
    const groups = savedItemGroups(library, ["note"], "elephant");
    expect(groups.flatMap(group => group.items.map(item => item.id)).sort()).toEqual(["note-a", "note-b"]);
    expect(groups.flatMap(group => group.items).find(item => item.id === "note-a")).toMatchObject({ time: 30 });
  });
});
