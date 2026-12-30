import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { get } from "svelte/store";
import { closePaste, pasteFromClipboard, pasteRequest, submitPaste } from "../src/paste-dialog";
import { parseMarkerClipboard } from "../src/marker-clipboard";

const options = (apply: (copied: string) => unknown) => ({ title: ["Paste bookmarks", "Вставить закладки"] as [string, string], multiline: true, placeholder: ["00:52 Bookmark", "00:52 Закладка"] as [string, string], apply: apply as (copied: string) => string | void });

describe("paste window (owner request of 2026-12-28)", () => {
  test("a refused clipboard read opens an empty window instead of an error", async () => {
    closePaste();
    let applied = 0;
    await pasteFromClipboard(options(() => { applied++; }), () => Promise.reject(new DOMException("Read permission denied.", "NotAllowedError")));
    expect(applied).toBe(0);
    expect(get(pasteRequest)).toMatchObject({ value: "", error: "", multiline: true, busy: false });
  });

  test("an accepted clipboard text does not open the window", async () => {
    closePaste();
    const saved: string[] = [];
    await pasteFromClipboard(options(copied => { saved.push(copied); }), async () => "00:10 One");
    expect(saved).toEqual(["00:10 One"]);
    expect(get(pasteRequest)).toBeNull();
  });

  test("a refused text stays in the window with its problem; a corrected text closes it", async () => {
    closePaste();
    const saved: { time: number; label: string }[][] = [];
    const apply = (copied: string) => { saved.push(parseMarkerClipboard(copied, 600)); };
    await pasteFromClipboard(options(apply), async () => "00:10 One\nno time here");
    expect(get(pasteRequest)).toMatchObject({ value: "00:10 One\nno time here" });
    expect(get(pasteRequest)?.error).toContain("00:52");
    await submitPaste("00:10 One\n99:99:99 Too late");
    expect(get(pasteRequest)).toMatchObject({ value: "00:10 One\n99:99:99 Too late", busy: false });
    expect(get(pasteRequest)?.error).not.toBe("");
    await submitPaste("00:10 One\n01:05 Two");
    expect(get(pasteRequest)).toBeNull();
    expect(saved).toEqual([[{ time: 10, label: "One" }, { time: 65, label: "Two" }]]);
  });

  test("a returned problem text keeps the window open", async () => {
    closePaste();
    await pasteFromClipboard({ ...options(copied => copied.includes("https://") ? undefined : "No link / Нет ссылки"), multiline: false }, async () => "plain words");
    expect(get(pasteRequest)).toMatchObject({ value: "plain words", error: "No link / Нет ссылки", multiline: false });
    await submitPaste("https://youtu.be/jNQXAC9IVRw");
    expect(get(pasteRequest)).toBeNull();
  });

  test("every paste action reads the clipboard through the paste window", async () => {
    for (const file of ["src/LibraryPanel.svelte", "src/PlaybackTimeline.svelte", "src/Player.svelte"]) expect(await readFile(file, "utf8")).not.toContain("navigator.clipboard.readText");
    // The Player list has no Paste of its own since menu 3 (2026-12-29): the Markers edit mode pastes through the panel.
    for (const file of ["src/LibraryPanel.svelte", "src/Player.svelte"]) expect(await readFile(file, "utf8")).toMatch(/(pasteFromClipboard|openPaste)\(/);
    const player = await readFile("src/Player.svelte", "utf8");
    expect(player).toContain("<PasteDialog {russian} />");
    expect(player).not.toContain("clipboardFailure");
  });
});
