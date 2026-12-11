import { expect, test } from "bun:test";
import type { LibraryRecord } from "../src/data/model";
import { savedPlaybackQueue } from "../src/playback-queue";
import { recordingPlaylist } from "../src/playlist-view";

test("saved playback queues restore only valid bounded state", () => {
  expect(savedPlaybackQueue({ id: "pl-1", mediaIds: ["a", "b", "c"], idx: 1 })).toEqual({ id: "pl-1", mediaIds: ["a", "b", "c"], idx: 1 });
  expect(savedPlaybackQueue({ id: "playback-queue", mediaIds: ["a"], idx: -1 })).toEqual({ id: "playback-queue", mediaIds: ["a"], idx: -1 });
  for (const value of [null, [], { id: "pl", mediaIds: [], idx: 0 }, { id: "pl", mediaIds: ["a"], idx: 1 }, { id: "pl", mediaIds: ["a"], idx: -2 }, { id: "pl", mediaIds: ["A"], idx: 0 }, { id: "", mediaIds: ["a"], idx: 0 }, { id: "pl", mediaIds: ["a"], idx: 0.5 }]) {
    expect(savedPlaybackQueue(value)).toBeNull();
  }
});

test("player links the current recording to its playlist", () => {
  const playlist = (id: string, title: string, mediaIds: string[]) => ({ id, kind: "playlist", value: { title, mediaIds } }) as unknown as LibraryRecord;
  const records = [playlist("first", "Lectures", ["a", "b"]), playlist("second", "Favorites", ["b"])];
  expect(recordingPlaylist(records, "a")).toEqual({ id: "first", title: "Lectures" });
  expect(recordingPlaylist(records, "b", "second")).toEqual({ id: "second", title: "Favorites" });
  expect(recordingPlaylist(records, "b", null, "Favorites")).toEqual({ id: "second", title: "Favorites" });
  expect(recordingPlaylist(records, "b", "missing")).toEqual({ id: "first", title: "Lectures" });
  expect(recordingPlaylist(records, "c")).toBeUndefined();
  expect(recordingPlaylist(records, null)).toBeUndefined();
});
