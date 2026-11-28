import { describe, expect, test } from "bun:test";
import { DraftHistory } from "../src/draft-history";
import { editorPoints } from "../src/editor-timeline";
import type { Library } from "../src/data/model";

describe("recording editor draft history", () => {
  test("groups typing, supports redo and discards the redo branch after a new edit", () => {
    const history = new DraftHistory("original");
    history.record("first", 1000); history.record("first word", 1200); history.record("second", 3000);
    expect(history.undo()).toBe("first word"); expect(history.undo()).toBe("original");
    expect(history.redo()).toBe("first word"); history.record("replacement", 3100);
    expect(history.canRedo).toBe(false); expect(history.undo()).toBe("first word");
  });
  test("separate recording histories retain their own drafts", () => {
    const first = new DraftHistory("A"), second = new DraftHistory("B");
    first.record("A edited", 1000); second.record("B edited", 1000);
    expect(first.undo()).toBe("A"); expect(second.undo()).toBe("B"); expect(first.redo()).toBe("A edited");
  });
  test("formatting stays separate from fast typing before and after the command", () => {
    const history = new DraftHistory("word");
    history.record("word typed", 1000); history.breakGroup();
    history.record("**word typed**", 1100); history.breakGroup();
    history.record("**word typed** after", 1200);
    expect(history.undo()).toBe("**word typed**"); expect(history.undo()).toBe("word typed"); expect(history.undo()).toBe("word");
    expect(history.redo()).toBe("word typed"); expect(history.redo()).toBe("**word typed**");
  });
});

test("editor timeline includes only the recording and selected subtitle track", () => {
  const library: Library = { schemaVersion: 1, records: [
    { id: "media-a", kind: "media", updatedAt: 1, value: { title: "A", file: null, mediaType: "audio", sourceId: null } },
    { id: "bookmark-a", kind: "bookmark", updatedAt: 1, value: { mediaId: "media-a", time: 20, label: "mark" } },
    { id: "bookmark-b", kind: "bookmark", updatedAt: 1, value: { mediaId: "media-b", time: 20, label: "other" } },
    { id: "chapter-a", kind: "chapter", updatedAt: 1, value: { mediaId: "media-a", start: 10, end: 40, title: "chapter" } },
    { id: "subtitle-a", kind: "text", updatedAt: 1, value: { targetId: "media-a", role: "subtitle", language: "ru", edited: null, original: "", cues: [{ start: 18, end: 22, text: "line" }] } },
    { id: "subtitle-b", kind: "text", updatedAt: 1, value: { targetId: "media-a", role: "subtitle", language: "en", edited: null, original: "", cues: [{ start: 18, end: 22, text: "other language" }] } },
  ] };
  const points = editorPoints(library, "media-a", "subtitle-a");
  expect(points.map(point => point.recordId)).toEqual(["chapter-a", "subtitle-a", "bookmark-a"]);
  expect(editorPoints(library, "missing", "subtitle-a")).toEqual([]);
});
