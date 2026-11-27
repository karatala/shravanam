import { test, expect } from "bun:test";
import { markerClipboardText, parseMarkerClipboard } from "../src/marker-clipboard";

test("marker text retains names and fractional positions without source identifiers", () => {
  const markers = [{ time: 52.375, label: "Named marker" }, { time: 3723.5, label: "" }];
  const text = markerClipboardText(markers);
  expect(text).toBe("00:52.375\tNamed marker\n1:02:03.5\t");
  expect(parseMarkerClipboard(text, 4000)).toEqual(markers);
});

test("pasted marker lines are validated against the destination recording and deduplicated", () => {
  expect(parseMarkerClipboard("00:52 Name\n00:52 Name", 60)).toEqual([{ time: 52, label: "Name" }]);
  expect(() => parseMarkerClipboard("01:01 Late", 60)).toThrow("within this recording");
  expect(() => parseMarkerClipboard("https://example.com", 60)).toThrow("Each line");
  expect(() => parseMarkerClipboard("00:99 Bad", 120)).toThrow("Cannot read time");
  expect(() => parseMarkerClipboard("00:01 " + "a".repeat(161), 60)).toThrow("160");
});
