import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { closeLibraryStore, openLibraryStore } from "./open-library";
import { marksInCommand, saveMarkCommands, validLibraryCommand, type NewMark } from "../src/library";
import { recordChanges, revertCommands } from "../src/recording-history";
import type { LibraryRecord } from "../src/data/model";

const chapters = (mediaId: string, count: number): NewMark[] => Array.from({ length: count }, (_, idx) => ({ kind: "chapter", value: { mediaId, title: `Chapter ${idx + 1}`, start: idx * 60, end: idx * 60 + 60 } }));

describe("many chapters or bookmarks of one action", () => {
  test("go to the library in one command, and only a very long list has more", () => {
    expect(saveMarkCommands([])).toEqual([]);
    expect(saveMarkCommands(chapters("book", 57))).toHaveLength(1);
    expect(saveMarkCommands(chapters("book", marksInCommand + 1)).map(command => command.type === "save-marks" && command.marks.length)).toEqual([marksInCommand, 1]);
  });

  test("each mark is checked as a single save", () => {
    const [mark] = chapters("book", 1);
    expect(validLibraryCommand({ type: "save-marks", marks: [mark, { kind: "bookmark", value: { mediaId: "book", time: 5, label: "" } }] })).toBe(true);
    expect(validLibraryCommand({ type: "save-marks", marks: [] })).toBe(false);
    expect(validLibraryCommand({ type: "save-marks", marks: [mark, null] })).toBe(false);
    expect(validLibraryCommand({ type: "save-marks", marks: [{ ...mark, id: "chapter-1" }] })).toBe(false);
    expect(validLibraryCommand({ type: "save-marks", marks: [{ kind: "note", value: { targetId: "book", text: "Text", time: null } }] })).toBe(false);
    expect(validLibraryCommand({ type: "save-marks", marks: [{ kind: "chapter", value: { mediaId: "book", title: "Chapter", start: -1, end: 5 } }] })).toBe(false);
  });

  test("the desktop saves all of them or none", async () => {
    const profile = await mkdtemp(join("tmp", "save-marks-"));
    try {
      const library = await openLibraryStore(profile), { mediaId } = await library.bindLocal({ key: "book", name: "Book.mp3", kind: "audio", file: { name: "Book.mp3", size: 5, lastModified: 1 } });
      const saved = () => library.snapshot().records.filter((record: LibraryRecord) => record.kind === "chapter").length;
      await library.addMarks(chapters(mediaId, 57));
      expect(saved()).toBe(57);
      await expect(library.addMarks([...chapters(mediaId, 2), ...chapters("unknown", 1)])).rejects.toThrow();
      expect(saved()).toBe(57);
    } finally { closeLibraryStore(profile); }
  });

  test("Undo of a removal brings them back in one command", () => {
    const removed = chapters("book", 3).map((mark, idx) => ({ id: `chapter-${idx}`, updatedAt: 1, ...mark }) as LibraryRecord);
    expect(revertCommands(recordChanges(removed, []), []).map(command => command.type)).toEqual(["save-marks"]);
  });
});
