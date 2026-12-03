import { expect, test } from "bun:test";
import { recentHistoryRows, type RecentFile } from "../src/recent-history";
import type { BrowserMediaVisit } from "../src/sources";

const groups = [
  { mediaId: "a", title: "Chapter 2", listenedSeconds: 30, sessions: [{ id: "s", title: "Chapter 2", mediaId: "a", startedAt: 50, endedAt: 100, from: 0, to: 30 }] },
  { mediaId: "b", title: "Chapter 1", listenedSeconds: 0, sessions: [] },
];
const visit: BrowserMediaVisit = { title: "Chapter 3", url: "https://example.com/song", kind: "audio", playedAt: 150 };
const files: RecentFile[] = [
  { title: "Chapter 2", mediaId: "a", target: "select", item: { id: "local-a", kind: "audio", name: "2.mp3" } },
  { title: "Chapter 10", target: "recent", item: { id: "c", kind: "video", name: "10.mp4" } },
];

test("history interleaves browser visits, listening sessions and resume points while keeping one logical file entry", () => {
  const rows = recentHistoryRows(groups, [...files, files[1]], [visit], "b", 200, "all", "", "default", false);
  expect(rows.map(row => row.title)).toEqual(["Chapter 1", "Chapter 3", "Chapter 2", "Chapter 10"]);
  const browser = rows.find(row => row.kind === "browser");
  expect(browser?.visit.url).toBe(visit.url);
  const file = rows.find(row => row.kind === "file");
  expect(file?.file.target).toBe("recent");
});

test("one search and title sort apply across sources while source filters isolate their entries", () => {
  const rows = (filter: "all" | "player" | "browser", query = "chapter") =>
    recentHistoryRows(groups, files, [visit], "b", 200, filter, query, "title-desc", false);
  expect(rows("all").map(row => row.title)).toEqual(["Chapter 10", "Chapter 3", "Chapter 2", "Chapter 1"]);
  expect(rows("player").map(row => row.kind)).toEqual(["file", "group", "group"]);
  expect(rows("browser", "song example").map(row => row.title)).toEqual(["Chapter 3"]);
});
