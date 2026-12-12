import { expect, test } from "bun:test";
import { readCachedAvailability, readCachedCover, writeCachedAvailability, writeCachedCover } from "../src/player-startup-cache";

function memory() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
}

test("startup cover applies only to the same recording and remembers a missing cover", () => {
  const storage = memory();
  expect(readCachedCover(storage, "a")).toBeUndefined();
  writeCachedCover(storage, "a", "https://i.ytimg.com/vi/x/maxresdefault.jpg");
  expect(readCachedCover(storage, "a")).toBe("https://i.ytimg.com/vi/x/maxresdefault.jpg");
  expect(readCachedCover(storage, "b")).toBeUndefined();
  writeCachedCover(storage, "b", undefined);
  expect(readCachedCover(storage, "b")).toBeNull();
  writeCachedCover(storage, "c", "data:image/jpeg;base64," + "a".repeat(300 * 1024));
  expect(readCachedCover(storage, "c")).toBeUndefined();
  storage.setItem("shravanam.player.cover", "{broken");
  expect(readCachedCover(storage, "a")).toBeUndefined();
});

test("startup download state keeps only confirmed results for the same address", () => {
  const storage = memory();
  writeCachedAvailability(storage, "https://www.youtube.com/watch?v=x", "ready");
  expect(readCachedAvailability(storage, "https://www.youtube.com/watch?v=x")).toBe("ready");
  expect(readCachedAvailability(storage, "https://www.youtube.com/watch?v=y")).toBeUndefined();
  writeCachedAvailability(storage, "https://www.youtube.com/watch?v=x", "unknown");
  writeCachedAvailability(storage, "https://www.youtube.com/watch?v=x", "pending");
  expect(readCachedAvailability(storage, "https://www.youtube.com/watch?v=x")).toBe("ready");
  writeCachedAvailability(storage, "https://www.youtube.com/watch?v=x", "none");
  expect(readCachedAvailability(storage, "https://www.youtube.com/watch?v=x")).toBe("none");
});
