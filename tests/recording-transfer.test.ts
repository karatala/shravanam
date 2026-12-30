import { expect, test } from "bun:test";
import { recordingTransfers, savedShares, transferLabel } from "../src/recording-transfer";
import { linkInText } from "../src/source-clipboard";

const url = "https://www.youtube.com/watch?v=jNQXAC9IVRw";
const stream = { url, bytes: 25, total: 100, active: true };

test("the timeline takes the saved parts of the open recording only, from its most complete format", () => {
  const other = { url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ", bytes: 90, total: 100, active: false, ranges: [[0, 0.9]] as [number, number][] };
  const cachedStreams = [other, { ...stream, ranges: [[0, 0.25]] as [number, number][] }, { ...stream, bytes: 60, ranges: [[0, 0.6]] as [number, number][] }];
  expect(savedShares(cachedStreams, "https://youtu.be/jNQXAC9IVRw")).toEqual([[0, 0.6]]);
  expect(savedShares(cachedStreams, null)).toEqual([]);
  expect(savedShares([stream], url)).toEqual([]);
});

test("shows running work before stored copies and downloads before the cache", () => {
  expect(recordingTransfers([], [stream]).get(url)).toEqual({ state: "caching", percent: 25 });
  expect(recordingTransfers([], [{ ...stream, active: false }]).get(url)).toEqual({ state: "cached", percent: 25 });
  expect(recordingTransfers([{ url, status: "downloading", percent: 37.9 }], [stream]).get(url)).toEqual({ state: "downloading", percent: 37 });
  expect(recordingTransfers([{ url, status: "ready" }, { url, status: "downloading", percent: 5 }]).get(url)?.state).toBe("downloading");
  expect(recordingTransfers([{ url, status: "failed" }, { url, status: "ready" }], [stream]).get(url)).toEqual({ state: "saved" });
  expect(recordingTransfers([{ url: "https://youtu.be/jNQXAC9IVRw?t=5", status: "queued" }]).get(url)).toEqual({ state: "queued" });
  expect(recordingTransfers([{ url, status: "cancelled" }], [{ ...stream, bytes: 0, active: false }]).size).toBe(0);
  expect(transferLabel({ state: "caching", percent: 25 }, true)).toBe("Сохраняется в кеш · 25%");
});

test("a paused download has its own state with its share, apart from a waiting one", () => {
  expect(recordingTransfers([{ url, status: "paused", percent: 45.5 }]).get(url)).toEqual({ state: "paused", percent: 45 });
  expect(recordingTransfers([{ url, status: "waiting", percent: 10 }]).get(url)).toEqual({ state: "queued" });
  expect(recordingTransfers([{ url, status: "paused" }, { url, status: "queued" }]).get(url)?.state).toBe("queued");
  expect(transferLabel({ state: "paused", percent: 45 }, true)).toBe("Загрузка на паузе · 45%");
  expect(transferLabel({ state: "saved" }, false)).toBe("Downloaded");
});

test("finds one link in copied text", () => {
  expect(linkInText(`Me at the zoo\n${url}`)).toBe(url);
  expect(linkInText("(https://youtu.be/jNQXAC9IVRw).")).toBe("https://youtu.be/jNQXAC9IVRw");
  expect(linkInText(" youtu.be/jNQXAC9IVRw ")).toBe("https://youtu.be/jNQXAC9IVRw");
  for (const text of ["", "book", "note.txt", "two words example.org/audio"]) expect(linkInText(text)).toBeNull();
  expect(linkInText(`https://example.org/${"a".repeat(2048)}`)).toBeNull();
});
