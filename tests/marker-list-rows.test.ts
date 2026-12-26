import { describe, expect, test } from "bun:test";
import { markerListEntries } from "../src/marker-list-rows";

type Row = { id: string; kind: string };
const rows: Row[] = [
  { id: "c1", kind: "chapter" }, { id: "p1", kind: "pause" }, { id: "b1", kind: "bookmark" },
  { id: "p2", kind: "pause" }, { id: "r1", kind: "rewind" }, { id: "r2", kind: "rewind" }, { id: "c2", kind: "chapter" }, { id: "p3", kind: "pause" },
];
const quiet = (row: Row) => row.kind === "pause" || row.kind === "rewind";

describe("marker list entries", () => {
  test("pauses and rewinds in a row become one run; single ones stay rows", () => {
    const entries = markerListEntries(rows, quiet, row => row.id, true);
    expect(entries.map(entry => entry.type === "run" ? `run:${entry.key}:${entry.rows.length}` : entry.row.id)).toEqual(["c1", "p1", "b1", "run:p2:3", "c2", "p3"]);
  });
  test("without grouping every row is its own entry", () => {
    expect(markerListEntries(rows, quiet, row => row.id, false).every(entry => entry.type === "row")).toBe(true);
  });
  test("a long run keeps every row in order", () => {
    const many = [...Array(12).keys()].map(idx => ({ id: `p${idx}`, kind: idx % 2 ? "rewind" : "pause" }));
    const [entry] = markerListEntries(many, quiet, row => row.id, true);
    expect(entry?.type === "run" ? entry.rows.map(row => row.id) : []).toEqual(many.map(row => row.id));
  });
});
