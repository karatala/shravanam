import { expect, test } from "bun:test";
import { currentAndroidRecords } from "../src/data/android-records-read";
import { newAndroidRecords, readAndroidRecords } from "../src/data/android-records";

test("a request reads an already validated library text into new objects and still checks any other text", () => {
  const store = newAndroidRecords();
  store.library.records.push({ id: "m-one", kind: "media", updatedAt: 1, value: { title: "One", mediaType: "audio", file: null, sourceId: null } });
  const saved = JSON.stringify(store);
  const first = currentAndroidRecords(saved, ""), again = currentAndroidRecords(saved, saved);
  expect(first).toEqual(readAndroidRecords(saved));
  expect(again).toEqual(first);
  expect(again).not.toBe(first);
  expect(again.library.records[0]).not.toBe(first.library.records[0]);
  const { omitted, ...legacy } = store;
  expect(currentAndroidRecords(JSON.stringify(legacy), JSON.stringify(legacy)).omitted).toEqual({});
  const broken = JSON.stringify({ ...store, library: { schemaVersion: 1, records: [{ id: "m-one", kind: "media", updatedAt: 1, value: { title: 5 } }] } });
  expect(() => currentAndroidRecords(broken, saved)).toThrow();
  expect(() => currentAndroidRecords(broken, "")).toThrow();
});