import { expect, test } from "bun:test";
import { extractLocalChapters, importLocalChapterRecords } from "../src/local-chapters";
import { validateLibrary, type Library } from "../src/data/model";
const be = (value: number, length = 4): number[] => Array.from({ length }, (_, index) => Math.floor(value / 256 ** (length - index - 1)) & 255);
const str = (value: string) => Array.from(new TextEncoder().encode(value));
const atom = (type: string, ...parts: number[][]) => { const bytes = parts.flat(); return [...be(bytes.length + 8), ...str(type), ...bytes]; };
const full = (type: string, ...parts: number[][]) => atom(type, [0, 0, 0, 0], ...parts);
const read = (bytes: number[]) => extractLocalChapters(bytes.length, (offset, size) => bytes.slice(offset, offset + size));
export function id3Fixture() { const title = [...str("TIT2"), ...be(1 + str("Вступление").length), 0, 0, 3, ...str("Вступление")]; const frame = [...str("part-1"), 0, ...be(1000), ...be(5000), ...be(0xffffffff), ...be(0xffffffff), ...title]; const data = [...str("CHAP"), ...be(frame.length), 0, 0, ...frame]; const sync = [21, 14, 7, 0].map(shift => data.length >> shift & 127); return [...str("ID3"), 3, 0, 0, ...sync, ...data, ...Array(20).fill(0)]; }
test("local ID3 CHAP times are milliseconds and UTF-8 titles stay intact", () => { expect(read(id3Fixture())).toEqual([{ start: 1, end: 5, title: "Вступление" }]); });
test("MP4 chpl reads only metadata even when mdat is twenty gigabytes", () => {
  const size = 20 * 1024 ** 3, header = [...be(1), ...str("mdat"), ...be(size, 8)];
  const moov = atom("moov", atom("udta", atom("chpl", [1, 0, 0, 0, 0, 0, 0, 0, 2], [...be(0, 8), 3, ...str("One")], [...be(125000000, 8), 3, ...str("Two")])));
  let count = 0; const chapters = extractLocalChapters(size + moov.length, (offset, length) => { count += length; return offset < size ? header.slice(offset, offset + length) : moov.slice(offset - size, offset - size + length); }, 30);
  expect(chapters).toEqual([{ start: 0, end: 12.5, title: "One" }, { start: 12.5, end: 30, title: "Two" }]); expect(count).toBeLessThan(1024);
});
test("version-zero chpl omits the optional reserved word", () => { expect(read(atom("moov", atom("udta", full("chpl", [1], [...be(10000000, 8), 3, ...str("One")]))))).toEqual([{ start: 1, end: 1, title: "One" }]); });
export function quickTimeFixture() {
  const one = [0, 3, ...str("One")], two = [0, 3, ...str("Two")], data = atom("mdat", one, two);
  const tkhd = (id: number) => full("tkhd", be(0), be(0), be(id));
  const audio = atom("trak", tkhd(1), atom("tref", atom("chap", be(2))));
  const table = atom("stbl", full("stsz", be(0), be(2), be(one.length), be(two.length)), full("stco", be(1), be(8)), full("stsc", be(1), be(1), be(2), be(1)), full("stts", be(2), be(1), be(10000), be(1), be(20000)));
  const text = atom("trak", tkhd(2), atom("mdia", full("mdhd", be(0), be(0), be(1000)), atom("minf", table)));
  return [...data, ...atom("moov", audio, text)];
}
test("standard M4B chapter track resolves stsc/stco/stsz/stts and seeks title samples", () => { expect(read(quickTimeFixture())).toEqual([{ start: 0, end: 10, title: "One" }, { start: 10, end: 30, title: "Two" }]); });
test("malformed sizes, excessive metadata and invalid chapter times are rejected without unbounded reads", () => {
  expect(() => read([...str("ID3"), 3, 0, 0, 127, 127, 127, 127])).toThrow();
  expect(() => read(atom("moov", [...be(2), ...str("trak")]))).toThrow();
  expect(() => importLocalChapterRecords({ schemaVersion: 1, records: [] }, "missing", [])).toThrow();
  expect(read(Array(30).fill(0))).toEqual([]);
});
test("chapter import preserves manual chapters, edits and tombstones and is deterministic", () => {
  const library: Library = validateLibrary({ schemaVersion: 1, records: [{ id: "recording", kind: "media", updatedAt: 0, value: { title: "Book", mediaType: "audio", file: null, sourceId: null } }] });
  const chapters = [{ start: 0, end: 10, title: "One" }, { start: 10, end: 20, title: "Two" }], imported = importLocalChapterRecords(library, "recording", chapters);
  library.records.push({ ...imported[0], value: { ...imported[0].value as any, title: "My title" } });
  library.tombstones = [{ id: imported[1].id, kind: "chapter", deletedAt: 1, revision: { changeId: "d00000000000000000000000000000000:1", clock: { d00000000000000000000000000000000: 1 } } }];
  expect(importLocalChapterRecords(library, "recording", chapters)).toEqual([]); expect(library.records[1].value).toMatchObject({ title: "My title" });
  const long = "r".repeat(96), copy: Library = { schemaVersion: 1, records: [{ ...library.records[0], id: long }] as any };
  expect(importLocalChapterRecords(copy, long, chapters)[0].id.length).toBeLessThanOrEqual(96);
  expect(() => importLocalChapterRecords(library, "recording", [{ start: NaN, end: 2, title: "Bad" }])).toThrow();
});
