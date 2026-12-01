import { expect, test } from "bun:test";
import { resumeHistory } from "../src/library";
import { canonical, validateLibrary, type Library, type LibraryRecord } from "../src/data/model";
import { recordingStateId } from "../src/recording-trash";

const file = { name: "Book.mp3", size: 12, lastModified: 1 };
const library = (records: LibraryRecord[] = []): Library => validateLibrary({ schemaVersion: 1, records: [
  { id: "current", kind: "media", updatedAt: 1, value: { title: "My full recording title", sourceId: null, mediaType: "audio", file } },
  { id: "other", kind: "media", updatedAt: 1, value: { title: "Other recording", sourceId: null, mediaType: "audio", file: null } },
  ...records,
] });
const progress: LibraryRecord = { id: "progress", kind: "progress", updatedAt: 2, value: { mediaId: "current", position: 42, duration: 100, completed: false } };
const history: LibraryRecord = { id: "session", kind: "history", updatedAt: 2, value: { mediaId: "current", startedAt: 1000, endedAt: 61000, from: 0, to: 60 } };

test("a current recording with a saved position has one titled resume card even without listening history", () => {
  const saved = library([progress]), before = canonical(saved);
  expect(resumeHistory(saved, "", "current")).toEqual([{ mediaId: "current", title: "My full recording title", listenedSeconds: 0, sessions: [] }]);
  expect(canonical(saved)).toBe(before);
  expect(resumeHistory(library(), "", "current")).toEqual([]);
  expect(resumeHistory(saved, "", "missing")).toEqual([]);
  expect(resumeHistory(saved, "", null)).toEqual([]);
});

test("a current recording already represented by history is not injected twice or reordered", () => {
  const saved = library([progress, history, { id: "newer-session", kind: "history", updatedAt: 3, value: { mediaId: "other", startedAt: 70000, endedAt: 130000, from: 4, to: 64 } }]);
  const groups = resumeHistory(saved, "", "current");
  expect(groups.map(group => group.mediaId)).toEqual(["other", "current"]);
  expect(groups.filter(group => group.mediaId === "current")).toHaveLength(1);
  expect(groups[1]).toMatchObject({ title: "My full recording title", listenedSeconds: 60 });
  expect(groups[1].sessions).toHaveLength(1);
});

test("resume cards honor all query words and keep trash state out of both history and position-only cards", () => {
  const saved = library([progress, history]);
  expect(resumeHistory(saved, "  FULL title ", "current")).toHaveLength(1);
  expect(resumeHistory(saved, "full missing", "current")).toEqual([]);
  const state: LibraryRecord = { id: recordingStateId("current"), kind: "recording-state", updatedAt: 3, value: { mediaId: "current", trashed: true } };
  const hidden = library([progress, history, state]);
  expect(resumeHistory(hidden, "", "current")).toEqual([]);
  expect(resumeHistory(library([progress, state]), "", "current")).toEqual([]);
  state.value.trashed = false;
  expect(resumeHistory(hidden, "", "current")).toHaveLength(1);
});

test("matching-file position hints can represent the current file while unrelated positions cannot", () => {
  const alias: LibraryRecord = { id: "alias", kind: "media", updatedAt: 1, value: { title: "An imported copy", sourceId: null, mediaType: "audio", file: { ...file } } };
  const aliasPosition: LibraryRecord = { id: "alias-progress", kind: "progress", updatedAt: 2, value: { mediaId: "alias", position: 35, duration: 100, completed: false } };
  const saved = library([alias, aliasPosition]);
  expect(resumeHistory(saved, "full title", "current")).toMatchObject([{ mediaId: "current", title: "My full recording title", sessions: [] }]);
  alias.value.file = { ...file, size: 13 };
  expect(resumeHistory(saved, "", "current")).toEqual([]);
});
