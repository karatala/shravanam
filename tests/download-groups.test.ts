import { expect, test } from "bun:test";
import { collectionTransfer, downloadGroupFacts, downloadWork, groupDownloadRows, isDownloadGroup, mediaByAddress } from "../src/download-groups";
import { validSourceCommand } from "../src/sources";

const playlist = (id: string, mediaIds: string[]) => ({ id, title: id, mediaIds, updatedAt: 1 });
const series = playlist("series", ["one", "two", "three"]), picks = playlist("picks", ["one", "four"]);
const memberships = new Map([["one", [picks, series]], ["two", [series]], ["three", [series]], ["four", [picks]]]);
const names = (rows: ReturnType<typeof groupDownloadRows<string>>) => rows.map(row => isDownloadGroup(row) ? `${row.playlist.id}: ${row.rows.join()}` : row);

test("downloads of one playlist become one card, and a recording is shown only once", () => {
  expect(names(groupDownloadRows(["four", "alone", "two", "one"], memberships, row => row))).toEqual(["picks: four,one", "alone", "two"]);
  expect(names(groupDownloadRows(["one", "two", "three", "four"], memberships, row => row))).toEqual(["series: one,two,three", "four"]);
  expect(groupDownloadRows(["one", "two"], undefined, row => row)).toEqual(["one", "two"]);
});

test("a playlist card counts every kind of work and the progress of the running file", () => {
  const members = [{ status: "ready" }, { status: "downloading", percent: 50 }, { status: "waiting" }, { status: "interrupted" }].map(({ status, percent }) => ({ work: downloadWork(status), percent }));
  expect(downloadGroupFacts(members)).toEqual({ total: 4, ready: 1, active: 1, queued: 1, paused: 0, stopped: 1, percent: 37 });
});

test("a library card shows the download state of its playlist by the address of each recording", () => {
  const cards = new Map<string, { sourceUrl?: string }>([["one", { sourceUrl: "https://youtu.be/dQw4w9WgXcQ" }], ["two", { sourceUrl: "https://youtu.be/jNQXAC9IVRw" }], ["local", {}]]);
  expect(mediaByAddress(cards)("https://www.youtube.com/watch?v=jNQXAC9IVRw")).toBe("two");
  const states = new Map<string, import("../src/recording-transfer").RecordingTransfer>([["https://www.youtube.com/watch?v=dQw4w9WgXcQ", { state: "saved" }], ["https://www.youtube.com/watch?v=jNQXAC9IVRw", { state: "downloading", percent: 20 }]]);
  expect(collectionTransfer([...cards.keys()], cards, url => states.get(url))).toEqual({ state: "downloading", percent: 60 });
  expect(collectionTransfer(["one"], cards, url => states.get(url))).toBeUndefined();
});

test("the desktop queue accepts only known actions and download ids", () => {
  const id = "a".repeat(64);
  expect(validSourceCommand({ type: "downloads-queue", action: "move", ids: [id], beforeId: null })).toBe(true);
  expect(validSourceCommand({ type: "downloads-queue", action: "pause", ids: [id], beforeId: id })).toBe(false);
  expect(validSourceCommand({ type: "downloads-queue", action: "pause", ids: ["secret"] })).toBe(false);
  expect(validSourceCommand({ type: "downloads-queue", action: "pause", ids: [] })).toBe(false);
});
