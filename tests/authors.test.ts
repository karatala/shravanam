import { expect, test } from "bun:test";
import { authorGroups, authorSuggestions, cleanAuthor, commonAuthorSuggestions } from "../src/authors";
import { validateLibrary, type Library } from "../src/data/model";
import { recordingStateId } from "../src/recording-trash";

function fixture(): Library {
  return validateLibrary({ schemaVersion: 1, records: [
    { id: "lecture", kind: "media", updatedAt: 1, value: { title: "Ivan Petrov - Lecture 5 | Morning class", author: "Ivan Petrov", mediaType: "audio", file: null, sourceId: null } },
    { id: "talk", kind: "media", updatedAt: 1, value: { title: "Questions and answers (Ivan Petrov)", mediaType: "audio", file: null, sourceId: null } },
    { id: "song", kind: "media", updatedAt: 1, value: { title: "Song", mediaType: "audio", file: null, sourceId: null } },
    { id: "old", kind: "media", updatedAt: 1, value: { title: "Old", author: "Ivan Petrov", mediaType: "audio", file: null, sourceId: null } },
    { id: recordingStateId("old"), kind: "recording-state", updatedAt: 1, value: { mediaId: "old", trashed: true } },
    { id: "progress", kind: "progress", updatedAt: 1, value: { mediaId: "lecture", position: 10, duration: 3600, completed: false } },
  ] });
}

test("author names are one trimmed line", () => {
  expect(cleanAuthor("  Ivan \n Petrov  ")).toBe("Ivan Petrov");
  expect(cleanAuthor("   ")).toBe("");
});
test("authors group recordings outside Trash and put recordings without author last", () => {
  expect(authorGroups(fixture())).toEqual([
    { author: "Ivan Petrov", mediaIds: ["lecture"], duration: 3600 },
    { author: "", mediaIds: ["talk", "song"], duration: 0 },
  ]);
});
test("suggestions come from title parts and brackets, never the whole title", () => {
  expect(authorSuggestions(fixture(), "lecture")).toEqual(["Ivan Petrov", "Morning class", "Lecture 5"]);
  expect(authorSuggestions(fixture(), "talk")[0]).toBe("Ivan Petrov");
  expect(authorSuggestions(fixture(), "song")).toEqual([]);
  expect(commonAuthorSuggestions(fixture(), ["lecture", "talk"])[0]).toBe("Ivan Petrov");
});
