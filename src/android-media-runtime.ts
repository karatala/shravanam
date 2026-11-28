import { extractLocalChapters } from "./local-chapters";
import { videoCaptionTracks, selectVideoCaptionTrack, indexVideoCaptions, videoCaptionAt, videoCaptionLanguages, type CaptionIndex, type VideoCaptionTrack } from "./video-captions";
import type { Library } from "./data/model";

// This scope executes only APK-bundled code. Binary reads remain in a granted native descriptor.
const globals = globalThis as unknown as Record<string, any>;
if (!globals.TextEncoder) globals.TextEncoder = class { encode(value: string) { const result: number[] = []; for (let index = 0; index < value.length; index++) { const code = value.charCodeAt(index); if (code < 128) result.push(code); else if (code < 2048) result.push(192 | code >> 6, 128 | code & 63); else if (code >= 0xd800 && code <= 0xdbff && index + 1 < value.length) { const next = value.charCodeAt(++index), point = 65536 + ((code & 1023) << 10) + (next & 1023); result.push(240 | point >> 18, 128 | point >> 12 & 63, 128 | point >> 6 & 63, 128 | point & 63); } else result.push(224 | code >> 12, 128 | code >> 6 & 63, 128 | code & 63); } return result; } };
let tracks: VideoCaptionTrack[] = [], indexed: CaptionIndex | null = null;
function decodeBase64(source: string) { const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"; const bytes: number[] = []; let buffer = 0, bits = 0; for (const char of source.replace(/=+$/, "")) { const value = alphabet.indexOf(char); if (value < 0) throw new Error("Invalid binary metadata"); buffer = buffer * 64 + value; bits += 6; if (bits >= 8) { bits -= 8; bytes.push(buffer >> bits & 255); buffer &= (1 << bits) - 1; } } return bytes; }
globals.shravanamMedia = (raw: string, read?: (offset: number, length: number) => string): string => {
  const input = JSON.parse(raw);
  if (input.type === "languages") return JSON.stringify({ languages: videoCaptionLanguages(input.languages) });
  if (input.type === "chapters") { if (!read) throw new Error("Missing granted chapter reader"); return JSON.stringify({ chapters: extractLocalChapters(input.size, (offset, length) => decodeBase64(read(offset, length)), input.duration ?? 0) }); }
  if (input.type === "tracks") {
    if (!input.library || input.library.schemaVersion !== 1 || !Array.isArray(input.library.records) || input.library.records.length > 20000) throw new Error("Invalid saved library");
    tracks = videoCaptionTracks(input.library as Library, input.mediaId);
    const selected = selectVideoCaptionTrack(tracks, input.selected ?? null, Array.isArray(input.languages) ? input.languages : []); indexed = selected ? indexVideoCaptions(selected.cues) : null;
    return JSON.stringify({ tracks: tracks.map(({ id, language, role }) => ({ id, language, role })), selected: selected?.id ?? "off" });
  }
  if (input.type === "select") { const track = input.id === "off" ? null : tracks.find(track => track.id === input.id); indexed = track ? indexVideoCaptions(track.cues) : null; return JSON.stringify({ selected: track?.id ?? "off" }); }
  if (input.type === "cue") return JSON.stringify({ text: indexed ? videoCaptionAt(indexed, input.seconds) : "" });
  throw new Error("Unknown media action");
};
