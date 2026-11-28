import type { Library, LibraryRecord } from "./data/model";

export type LocalChapter = { start: number; end: number; title: string };
type Read = (offset: number, length: number) => number[];
const limit = 4 * 1024 * 1024, maxChapters = 2000;
const fail = (message = "Unsupported or damaged chapter metadata") => { throw new Error(message); };
function uint(bytes: number[], at: number, length = 4) {
  if (at < 0 || at + length > bytes.length) return fail();
  let value = 0; for (let index = 0; index < length; index++) value = value * 256 + bytes[at + index];
  if (!Number.isSafeInteger(value)) return fail(); return value;
}
function ascii(bytes: number[], at: number, length: number) { return bytes.slice(at, at + length).map(value => String.fromCharCode(value)).join(""); }
function utf8(bytes: number[]) {
  // Metadata strings are untrusted; malformed sequences become replacement characters.
  let result = "";
  for (let index = 0; index < bytes.length;) {
    const first = bytes[index++]; if (first < 128) { result += String.fromCharCode(first); continue; }
    const count = first >= 194 && first <= 223 ? 1 : first >= 224 && first <= 239 ? 2 : first >= 240 && first <= 244 ? 3 : -1;
    let code = first & (count === 1 ? 31 : count === 2 ? 15 : 7), good = count >= 0 && index + count <= bytes.length;
    for (let part = 0; good && part < count; part++) { const next = bytes[index + part]; if (next < 128 || next > 191) good = false; else code = code * 64 + (next & 63); }
    if (!good || code > 0x10ffff || code >= 0xd800 && code <= 0xdfff || code < (count === 1 ? 128 : count === 2 ? 2048 : 65536)) { result += "\ufffd"; continue; }
    index += count; result += code < 65536 ? String.fromCharCode(code) : String.fromCharCode(0xd800 + ((code - 65536) >> 10), 0xdc00 + ((code - 65536) & 1023));
  }
  return result.replace(/\0/g, "").trim().slice(0, 4096);
}
function title(bytes: number[]) {
  const encoding = bytes.shift();
  if (encoding === 3) return utf8(bytes);
  if (encoding === 0) return ascii(bytes, 0, bytes.length).replace(/\0/g, "").trim().slice(0, 4096);
  let little = false, offset = 0;
  if (encoding === 1) { little = bytes[0] === 255 && bytes[1] === 254; offset = 2; }
  let result = "";
  for (; offset + 1 < bytes.length; offset += 2) result += String.fromCharCode(little ? bytes[offset] + bytes[offset + 1] * 256 : bytes[offset] * 256 + bytes[offset + 1]);
  return result.replace(/\0/g, "").trim().slice(0, 4096);
}
type Atom = { type: string; start: number; end: number; data: number };
function atoms(bytes: number[], start = 0, end = bytes.length): Atom[] {
  const result: Atom[] = [];
  while (start + 8 <= end) {
    let size = uint(bytes, start), head = 8;
    if (size === 1) { size = uint(bytes, start + 8, 8); head = 16; }
    if (size === 0) size = end - start;
    if (size < head || start + size > end || result.length >= 4096) return fail();
    result.push({ type: ascii(bytes, start + 4, 4), start, data: start + head, end: start + size }); start += size;
  }
  return result;
}
function child(bytes: number[], parent: Atom, type: string) { return atoms(bytes, parent.data, parent.end).find(atom => atom.type === type); }
function required(bytes: number[], parent: Atom, type: string): Atom { return child(bytes, parent, type) ?? fail(); }
function textTrack(bytes: number[], trak: Atom, read: Read): LocalChapter[] {
  const number = (atom: Atom, offset: number, length = 4) => offset < atom.data || offset + length > atom.end ? fail() : uint(bytes, offset, length);
  const mdia = required(bytes, trak, "mdia"), mdhd = required(bytes, mdia, "mdhd"), minf = required(bytes, mdia, "minf"), stbl = required(bytes, minf, "stbl");
  const scale = number(mdhd, mdhd.data + (bytes[mdhd.data] === 1 ? 20 : 12)); if (!scale) return fail();
  const sizes = required(bytes, stbl, "stsz"), size = number(sizes, sizes.data + 4), count = number(sizes, sizes.data + 8);
  if (!count || count > maxChapters) return fail();
  const lengths = Array.from({ length: count }, (_, index) => size || number(sizes, sizes.data + 12 + index * 4));
  const offsets = child(bytes, stbl, "stco") ?? required(bytes, stbl, "co64"), chunks = number(offsets, offsets.data + 4), stride = offsets.type === "co64" ? 8 : 4;
  if (!chunks || chunks > maxChapters) return fail();
  const mapping = required(bytes, stbl, "stsc"), mappings = number(mapping, mapping.data + 4);
  if (!mappings || mappings > maxChapters) return fail();
  const maps = Array.from({ length: mappings }, (_, index) => ({ first: number(mapping, mapping.data + 8 + index * 12), count: number(mapping, mapping.data + 12 + index * 12) }));
  if (maps[0].first !== 1 || maps.some((item, index) => !item.count || item.count > maxChapters || index > 0 && item.first <= maps[index - 1].first)) return fail();
  const timing = required(bytes, stbl, "stts"), entries = number(timing, timing.data + 4), durations: number[] = [];
  if (entries > maxChapters) return fail();
  for (let index = 0; index < entries; index++) { const repeat = number(timing, timing.data + 8 + index * 8), duration = number(timing, timing.data + 12 + index * 8); if (repeat + durations.length > count) return fail(); for (let part = 0; part < repeat; part++) durations.push(duration / scale); }
  if (durations.length !== count) return fail();
  const result: LocalChapter[] = []; let sample = 0, clock = 0, map = 0;
  for (let chunk = 1; chunk <= chunks; chunk++) {
    while (map + 1 < maps.length && maps[map + 1].first <= chunk) map++;
    let offset = number(offsets, offsets.data + 8 + (chunk - 1) * stride, stride);
    for (let part = 0; part < maps[map].count; part++) {
      if (sample >= count || lengths[sample] < 2 || lengths[sample] > 16384) return fail();
      const value = read(offset, lengths[sample]), length = uint(value, 0, 2);
      if (length > value.length - 2) return fail();
      result.push({ start: clock, end: clock + durations[sample], title: utf8(value.slice(2, length + 2)) || String(sample + 1) });
      offset += lengths[sample]; clock += durations[sample++];
    }
  }
  if (sample !== count) return fail(); return result;
}
function mp4(bytes: number[], read: Read): LocalChapter[] {
  const root: Atom = { type: "moov", start: 0, data: 0, end: bytes.length };
  const udta = child(bytes, root, "udta"), chpl = udta && child(bytes, udta, "chpl");
  if (chpl) {
    let at = chpl.data + (bytes[chpl.data] === 0 ? 4 : 8); const count = bytes[at++]; if (count === undefined || at > chpl.end) return fail(); const result: LocalChapter[] = [];
    for (let index = 0; index < count; index++) { const start = uint(bytes, at, 8) / 10000000; at += 8; const length = bytes[at++]; if (length === undefined || at + length > chpl.end) return fail(); const name = utf8(bytes.slice(at, at + length)); at += length; result.push({ start, end: start, title: name || String(index + 1) }); }
    return result;
  }
  const tracks = atoms(bytes).filter(atom => atom.type === "trak"), ids: number[] = [];
  for (const track of tracks) { const refs = child(bytes, track, "tref"), chap = refs && child(bytes, refs, "chap"); if (chap) for (let at = chap.data; at + 4 <= chap.end; at += 4) ids.push(uint(bytes, at)); }
  for (const track of tracks) { const head = child(bytes, track, "tkhd"); if (head && ids.includes(uint(bytes, head.data + (bytes[head.data] === 1 ? 20 : 12)))) return textTrack(bytes, track, read); }
  return [];
}
function id3(bytes: number[], version: number): LocalChapter[] {
  const result: LocalChapter[] = [];
  for (let at = 0; at + 10 <= bytes.length;) {
    const name = ascii(bytes, at, 4); if (!/^[A-Z0-9]{4}$/.test(name)) break;
    const size = version === 4 ? bytes.slice(at + 4, at + 8).reduce((value, next) => value * 128 + (next & 127), 0) : uint(bytes, at + 4);
    if (at + 10 + size > bytes.length || !size) return fail();
    if (name === "CHAP") {
      if (uint(bytes, at + 8, 2) !== 0) return fail("Compressed or unsynchronised chapter frames are not supported");
      let start = at + 10; while (start < at + 10 + size && bytes[start] !== 0) start++;
      start++; const seconds = uint(bytes, start) / 1000, until = uint(bytes, start + 4); let label = "";
      for (let inner = start + 16; inner + 10 <= at + 10 + size;) {
        const length = version === 4 ? bytes.slice(inner + 4, inner + 8).reduce((value, next) => value * 128 + (next & 127), 0) : uint(bytes, inner + 4);
        if (!length || inner + 10 + length > at + 10 + size) return fail();
        if (ascii(bytes, inner, 4) === "TIT2") label = title(bytes.slice(inner + 10, inner + 10 + length)); inner += 10 + length;
      }
      result.push({ start: seconds, end: until === 0xffffffff ? seconds : until / 1000, title: label || String(result.length + 1) }); if (result.length > maxChapters) return fail();
    }
    at += 10 + size;
  }
  return result;
}
export function checkedLocalChapters(input: unknown, duration = 0): LocalChapter[] {
  if (!Array.isArray(input) || input.length > maxChapters || !Number.isFinite(duration) || duration < 0 || duration > 315360000) return fail();
  const seen = new Set<number>();
  const result = input.map((item): LocalChapter => {
    if (!item || typeof item !== "object" || typeof item.start !== "number" || typeof item.end !== "number" || !Number.isFinite(item.start) || !Number.isFinite(item.end) || item.start < 0 || item.end < item.start || item.end > 315360000 || typeof item.title !== "string" || item.title.length > 4096) return fail();
    return { start: item.start, end: item.end, title: item.title.trim() };
  }).sort((a, b) => a.start - b.start).filter(item => { const millis = Math.round(item.start * 1000); if (seen.has(millis)) return false; seen.add(millis); return true; });
  return result.map((item, index) => ({ ...item, end: item.end > item.start ? item.end : Math.max(item.start, result[index + 1]?.start ?? duration), title: item.title || String(index + 1) }));
}
/** Sparse, bounded metadata reads. The platform host owns a granted, seekable descriptor. */
export function extractLocalChapters(size: number, source: Read, duration = 0): LocalChapter[] {
  if (!Number.isSafeInteger(size) || size < 10) return [];
  let budget = limit, calls = 0;
  const read: Read = (offset, length) => { if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 || offset + length > size || length > budget || ++calls > 8192) return fail("Chapter metadata exceeds the safe read limit"); budget -= length; const bytes = source(offset, length); if (bytes.length !== length || bytes.some(byte => !Number.isInteger(byte) || byte < 0 || byte > 255)) return fail(); return bytes; };
  const head = read(0, 10);
  if (ascii(head, 0, 3) === "ID3") { if (![3, 4].includes(head[3]) || head[5] !== 0 || head.slice(6).some(byte => byte > 127)) return fail("Unsupported ID3 chapter flags"); const length = head.slice(6).reduce((value, next) => value * 128 + next, 0); return checkedLocalChapters(id3(read(10, length), head[3]), duration); }
  for (let offset = 0, count = 0; offset + 8 <= size && count < 4096; count++) {
    const header = read(offset, Math.min(16, size - offset)); let length = uint(header, 0), data = 8;
    if (length === 1) { length = uint(header, 8, 8); data = 16; } if (length === 0) length = size - offset;
    if (length < data || offset + length > size) return [];
    if (ascii(header, 4, 4) === "moov") return checkedLocalChapters(mp4(read(offset + data, length - data), read), duration);
    offset += length;
  }
  return [];
}
/** Never overwrite manual edits or resurrect a removed imported chapter. */
export function importLocalChapterRecords(library: Library, mediaId: string, input: unknown, duration = 0): LibraryRecord[] {
  const media = library.records.find(record => record.id === mediaId && record.kind === "media"); if (!media) return fail("The recording changed");
  const existing = new Set([...library.records.map(record => record.id), ...(library.tombstones ?? []).map(record => record.id)]);
  const starts = new Set(library.records.flatMap(record => record.kind === "chapter" && record.value.mediaId === mediaId ? [Math.round(record.value.start * 1000)] : []));
  // Hex-encode a deterministic 64-bit pair to keep even 96-character media IDs bounded.
  let hash = 2166136261, second = 5381;
  for (const char of mediaId) { hash = Math.imul(hash ^ char.charCodeAt(0), 16777619); second = Math.imul(second, 33) ^ char.charCodeAt(0); }
  const prefix = `local-ch-${(hash >>> 0).toString(16)}-${(second >>> 0).toString(16)}`;
  return checkedLocalChapters(input, duration).flatMap(chapter => { const millis = Math.round(chapter.start * 1000), id = `${prefix}-${millis.toString(36)}`; if (existing.has(id) || starts.has(millis)) return []; starts.add(millis); return [{ id, kind: "chapter" as const, updatedAt: 0, value: { mediaId, ...chapter } }]; });
}
