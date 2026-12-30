import { expect, test } from "bun:test";
import { outOfSpace } from "../src/data/free-space";
import { libraryContents } from "../src/data/library-contents";
import { DataError, type Library, type LibraryRecord } from "../src/data/model";
import { libraryFailure } from "../src/library-client";

test("the contents of a copy count each thing once", () => {
  const media = (id: string, updatedAt = 1): LibraryRecord => ({ id, kind: "media", updatedAt, value: { title: id, mediaType: "audio", file: null, sourceId: null } });
  const library: Library = { schemaVersion: 1, records: [media("one"), media("one", 2), media("two"),
    { id: "mark", kind: "bookmark", updatedAt: 1, value: { mediaId: "one", time: 1, label: "" } }, { id: "part", kind: "chapter", updatedAt: 1, value: { mediaId: "one", start: 0, end: 2, title: "One" } },
    { id: "note", kind: "note", updatedAt: 1, value: { targetId: "one", text: "Note", time: null } }] };
  expect(libraryContents(library)).toEqual({ recordings: 2, marks: 2, notes: 1, texts: 0, covers: 0, playlists: 0, listened: 0 });
});

test("a full disk, browser or phone gives the message about free space, and other failures do not", () => {
  const full = [Object.assign(new Error("write"), { code: "ENOSPC" }), Object.assign(new DataError("storage"), { cause: Object.assign(new Error("database or disk is full"), { code: "SQLITE_FULL" }) }), new DOMException("quota", "QuotaExceededError"), Object.assign(new Error("Cannot save library file"), { code: "space" })];
  for (const error of full) { expect(outOfSpace(error)).toBe(true); expect(libraryFailure(error)).toContain("Не хватает свободного места"); }
  for (const error of [new DataError("storage"), new Error("Permission denied"), null, "ENOSPC"]) expect(outOfSpace(error)).toBe(false);
});
