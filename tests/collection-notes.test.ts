import { expect, test } from "bun:test";
import { validateLibrary, type LibraryRecord } from "../src/data/model";
import { validLibraryCommand } from "../src/library";

const playlist: LibraryRecord = { id: "playlist-a", kind: "playlist", updatedAt: 1, value: { title: "Lectures", mediaIds: [] } };
const note = (targetId: string): LibraryRecord => ({ id: "note-a", kind: "note", updatedAt: 2, value: { targetId, text: "About this list", time: null } });

test("a note can belong to a whole playlist", () => {
  expect(() => validateLibrary({ schemaVersion: 1, records: [playlist, note("playlist-a")] })).not.toThrow();
  expect(validLibraryCommand({ type: "save", kind: "note", value: { targetId: "playlist-a", text: "About this list", time: null } })).toBe(true);
});

test("a note still needs an existing target", () => {
  expect(() => validateLibrary({ schemaVersion: 1, records: [note("playlist-missing")] })).toThrow();
});
