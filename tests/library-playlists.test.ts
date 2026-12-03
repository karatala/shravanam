import { expect, test } from "bun:test";
import { validateLibrary, type LibraryRecord } from "../src/data/model";
import { groupPlaylistRows, libraryPlaylistIndex } from "../src/library-playlists";
import { recentHistoryRows } from "../src/recent-history";
import { recordingStateId } from "../src/recording-trash";

const media = (id: string, title: string): LibraryRecord => ({
  id, kind: "media", updatedAt: 1, value: { title, mediaType: "video", file: null, sourceId: null }
});
const library = validateLibrary({ schemaVersion: 1, records: [
  media("one", "Chapter one"), media("two", "Chapter two"), media("three", "Chapter three"), media("other", "Independent recording"),
  { id: "series", kind: "playlist", updatedAt: 100, value: { title: "Series", mediaIds: ["one", "two", "three"] } },
  { id: "picks", kind: "playlist", updatedAt: 80, value: { title: "Picks", mediaIds: ["one"] } },
  { id: "session", kind: "history", updatedAt: 80, value: { mediaId: "one", startedAt: 5, endedAt: 70, from: 0, to: 5 } },
  { id: "fresh-progress", kind: "progress", updatedAt: 500, value: { mediaId: "one", position: 0, duration: 0, completed: false } },
  { id: "real-progress", kind: "progress", updatedAt: 150, value: { mediaId: "two", position: 25, duration: 90, completed: false } },
  { id: "trashed-progress", kind: "progress", updatedAt: 200, value: { mediaId: "three", position: 0, duration: 90, completed: true } },
  { id: recordingStateId("three"), kind: "recording-state", updatedAt: 201, value: { mediaId: "three", trashed: true } }
] });

test("playlist cards collapse tracks and use the latest real position or session", () => {
  const index = libraryPlaylistIndex(library);
  const rows = groupPlaylistRows([
    { key: "one", updatedAt: 250, listenedSeconds: 30, materialCount: 2 },
    { key: "other", updatedAt: 200, listenedSeconds: 10, materialCount: 4 },
    { key: "two", updatedAt: 100, listenedSeconds: 40, materialCount: 1 },
  ], index.memberships, row => row.key);
  expect(rows.map(row => row.key)).toEqual(["playlist:series", "playlist:picks", "other"]);
  expect(rows[0]).toMatchObject({
    title: "Series", updatedAt: 250, playedAt: 150, listenedSeconds: 70, materialCount: 3,
    playlist: { mediaIds: ["one", "two"], last: { mediaId: "two", title: "Chapter two" } }
  });
  expect(rows[1]).toMatchObject({ title: "Picks", playedAt: 70, playlist: { last: { mediaId: "one" } } });
  expect(index.memberships.has("three")).toBe(false);
});

test("recent playlist cards are ordered by playback and a text search still finds the exact track", () => {
  const groups = [
    { mediaId: "one", title: "Chapter one", listenedSeconds: 5, sessions: [{ id: "session", title: "Chapter one", mediaId: "one", startedAt: 5, endedAt: 70, from: 0, to: 5 }] },
    { mediaId: "two", title: "Chapter two", listenedSeconds: 0, sessions: [] },
  ];
  const index = libraryPlaylistIndex(library);
  const visits = [{ url: "https://example.test/clip", title: "Site visit", playedAt: 100, kind: "video" as const }];
  const recent = (query: string) => recentHistoryRows(groups, [], visits, null, 0, "all", query, "default", false, index);
  expect(recent("").map(row => row.title)).toEqual(["Series", "Site visit", "Picks"]);
  expect(recent("chapter one").map(row => row.key)).toEqual(["media:one"]);
});
