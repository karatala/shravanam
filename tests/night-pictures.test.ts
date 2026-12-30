import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { defaultNightPictures, nightPicturesKey, picturesHidden, readNightPictures } from "../src/night-pictures";

const at = (day: number, time: string) => { const [hour, minute] = time.split(":").map(Number); return new Date(2026, 11, 27 + day, hour, minute); };
const source = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("pictures at night", () => {
  test("the setting is off by default and then hides nothing", () => {
    expect(defaultNightPictures).toEqual({ enabled: false, start: "22:00", end: "07:00", days: [0, 1, 2, 3, 4, 5, 6] });
    expect(picturesHidden(defaultNightPictures, at(0, "23:30"))).toBe(false);
    expect(picturesHidden(defaultNightPictures, at(0, "03:00"))).toBe(false);
  });

  test("a night over midnight hides pictures from its start until its end", () => {
    const night = { ...defaultNightPictures, enabled: true };
    expect(picturesHidden(night, at(0, "21:59"))).toBe(false);
    expect(picturesHidden(night, at(0, "22:00"))).toBe(true);
    expect(picturesHidden(night, at(1, "06:59"))).toBe(true);
    expect(picturesHidden(night, at(1, "07:00"))).toBe(false);
    expect(picturesHidden(night, at(1, "12:00"))).toBe(false);
  });

  test("the days are the days on which a night starts", () => {
    // 2026-12-27 is a Sunday (0); the night of Sunday goes on into Monday morning.
    const sundays = { ...defaultNightPictures, enabled: true, days: [0] };
    expect(picturesHidden(sundays, at(0, "23:00"))).toBe(true);
    expect(picturesHidden(sundays, at(1, "05:00"))).toBe(true);
    expect(picturesHidden(sundays, at(1, "23:00"))).toBe(false);
    expect(picturesHidden(sundays, at(0, "05:00"))).toBe(false);
  });

  test("a night inside one day also works", () => {
    const afternoon = { enabled: true, start: "13:00", end: "15:00", days: [0, 1, 2, 3, 4, 5, 6] };
    expect(picturesHidden(afternoon, at(2, "14:00"))).toBe(true);
    expect(picturesHidden(afternoon, at(2, "15:00"))).toBe(false);
  });

  test("a damaged saved value gives the default", () => {
    const storage = (value: string | null) => ({ getItem: (key: string) => key === nightPicturesKey ? value : null });
    expect(readNightPictures(storage("{bad"))).toEqual(defaultNightPictures);
    expect(readNightPictures(storage(JSON.stringify({ enabled: true, start: "25:00", end: "07:00", days: [1] })))).toEqual(defaultNightPictures);
    expect(readNightPictures(storage(JSON.stringify({ enabled: true, start: "23:00", end: "06:30", days: [5, 6] })))).toEqual({ enabled: true, start: "23:00", end: "06:30", days: [5, 6] });
  });

  test("covers are not shown and not loaded at night, and Settings finds the setting", () => {
    expect(source("RecordingCover.svelte")).toContain("{#if src && !failed && !$picturesOff}<img");
    const player = source("Player.svelte");
    expect(player).toContain("const playerCover = $derived($picturesOff ? undefined :");
    expect(player).toContain('if ($picturesOff || !nativePlayer || !mediaId || !quality || quality === "normal"');
    expect(source("LibraryPanel.svelte")).toContain("{:else if coverImage && !$picturesOff}");
    expect(source("settings-sections.ts")).toContain('entry("view", "Hide pictures and covers at night", "Ночью скрывать картинки и обложки")');
  });
});
