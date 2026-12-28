import {validAudioEffects, type AudioEffectsSettings} from "../audio-effects";
import { utf8Length } from "./utf8";
import { validSourceFeed, type SourceFeed } from "../source-feed-types";
import { recordingStateId } from "./recording-state-id";
export type FileIdentity = { name: string; size: number; lastModified: number; sha256?: string };
export type PlaybackSettings = { speed: number; backward: number; forward: number };
export type TextFragment = { textId: string; start: number; end: number; quote: string };
export type Values = {
  /** listened: the mark that the person set by hand. Without it the interface decides from playback (completed, or most of the duration heard). */
  "recording-state": { mediaId: string; trashed: boolean; listened?: boolean };
  "audio-effects": { mediaId: string; settings: AudioEffectsSettings };
  /** duration: seconds that the source reported before the recording was first opened, for example a playlist import. Saved progress gives the measured value later. */
  media: { title: string; album?: string; author?: string; duration?: number; mediaType: "audio" | "video"; file: FileIdentity | null; sourceId: string | null };
  source: { title: string; url: string; sourceType: "video" | "channel" | "playlist" | "site"; feed?: SourceFeed };
  progress: { mediaId: string; position: number; duration: number; completed: boolean };
  history: { mediaId: string; startedAt: number; endedAt: number; from: number; to: number };
  /** `versions`: texts that lost a conflict of the exchange on this device (db/versions.ts), the newest first. Only the tables fill them; a save does not keep them. */
  note: { targetId: string; text: string; time: number | null; fragment?: TextFragment; versions?: TextVersion[] };
  bookmark: { mediaId: string; time: number; label: string };
  /** A saved A-B loop of a recording: start and end in seconds, an optional name. */
  segment: { mediaId: string; start: number; end: number; label: string };
  text: { targetId: string; role: "description" | "comment" | "subtitle" | "transcript"; language: string; original: string; edited: string | null; cues: { start: number; end: number; text: string }[]; versions?: TextVersion[] };
  image: { targetId: string; role: "cover"; dataUrl: string };
  "youtube-materials": { mediaId: string; language: string };
  chapter: { mediaId: string; start: number; end: number; title: string };
  playlist: { title: string; mediaIds: string[]; sourceId?: string };
  settings: PlaybackSettings;
};
export type RecordKind = keyof Values;
/** Every record kind of this version. An archive of a newer version can have other kinds: reading leaves them out (archive.ts). */
export const recordKinds: readonly RecordKind[] = ["recording-state", "audio-effects", "media", "source", "progress", "history", "note", "bookmark", "segment", "text", "image", "youtube-materials", "chapter", "playlist", "settings"];
export type Revision = { changeId: string; clock: Record<string, number> };
export type Tombstone = { id: string; kind: RecordKind; revision: Revision; deletedAt: number };
export type LibraryRecord = { [Kind in RecordKind]: { id: string; kind: Kind; updatedAt: number; value: Values[Kind]; revision?: Revision } }[RecordKind];
export type Library = { schemaVersion: 1; records: LibraryRecord[]; tombstones?: Tombstone[] };
/** The limit of the library without the subtitles and transcripts. */
export const MAX_BYTES = 16 * 1024 * 1024;
/**
 * The own limit of all subtitles and transcripts (2026-12-28): the UTF-8 bytes of their original and edited texts. Their lines (`cues`) are parsed from these texts again, so they do not count.
 * 96 MiB holds about 300 hours of recognized speech with a full edited copy (a recognized hour is about 100-115 KB of SRT) or about 800 hours without edits. A computer and a browser use it.
 * One track keeps its limit of 1,000,000 characters, and a file of the shared folder its limit of 8 MiB.
 */
export const MAX_TIMED_TEXT_BYTES = 96 * 1024 * 1024;
/** The limit of an archive file: the library, the timed texts and their lines, which the archive keeps too. */
export const MAX_ARCHIVE_BYTES = MAX_BYTES + 3 * MAX_TIMED_TEXT_BYTES;
/**
 * The limit of all subtitles and transcripts on Android (2026-12-28), until a track is read only when it is needed. The Android library reads every track for each load, save and exchange, and makes its lines and records twice during a check:
 * about 7 bytes of memory for each byte of text. 16 MiB of text is about 120 MiB at the peak, which fits in the usual heap of 192-256 MiB; 96 MiB would need about 700 MiB. A file above it stays in the library folder and on the other devices.
 */
export const ANDROID_TIMED_TEXT_BYTES = 16 * 1024 * 1024;
/** A subtitle or transcript record: it counts toward MAX_TIMED_TEXT_BYTES and not toward MAX_BYTES. */
export const timedText = (record: { kind: string; value: unknown }) => record.kind === "text" && ["subtitle", "transcript"].includes((record.value as { role?: string }).role ?? "");
export const MAX_RECORDS = 20000;
export const MAX_IMAGE_BYTES = 256 * 1024;
export function validImageDataUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 32) return false;
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[2].length % 4 !== 0) return false;
  const bytes = match[2].length / 4 * 3 - (match[2].endsWith("==") ? 2 : match[2].endsWith("=") ? 1 : 0);
  if (bytes > MAX_IMAGE_BYTES) return false;
  try {
    const header = atob(match[2].slice(0, 16));
    return match[1] === "jpeg" ? header.startsWith("\xff\xd8\xff") : match[1] === "png" ? header.startsWith("\x89PNG\r\n\x1a\n") : header.startsWith("RIFF") && header.slice(8, 12) === "WEBP";
  } catch { return false; }
}
export const defaultSettings: PlaybackSettings = { speed: 1, backward: 15, forward: 30 };
export class DataError extends Error {
  constructor(public code: "format" | "version" | "size" | "integrity" | "reference" | "identity" | "changed" | "storage") { super(code); Object.setPrototypeOf(this, DataError.prototype); /* Android runs these rules as ES5, where a class made from Error loses its type. */ }
}
export const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  return JSON.stringify(value);
};
function assert(condition: unknown, code: DataError["code"] = "format"): asserts condition { if (!condition) throw new DataError(code); }
function object(value: unknown, keys: string, optional = ""): asserts value is Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  const expected = keys.split(" ");
  const allowed = [...expected, ...(optional ? optional.split(" ") : [])];
  assert(Object.keys(value).every(key => allowed.includes(key)) && expected.every(key => Object.hasOwn(value, key)));
}
const string = (value: unknown, max = 1000000): value is string => typeof value === "string" && value.length <= max;
export type TextVersion = { text: string; changed: number };
function versions(value: unknown) { if (value === undefined) return; assert(Array.isArray(value) && value.length <= 10); for (const item of value) { object(item, "text changed"); assert(string(item.text) && number(item.changed)); } }
/** Longest accepted source duration: 100 days in seconds. */
export const maxMediaDuration = 100 * 24 * 3600;
const number = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
const id = (value: unknown): value is string => typeof value === "string" && /^[a-z][a-z0-9_-]{0,95}$/.test(value);
export function validFile(value: unknown): value is FileIdentity {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const file = value as FileIdentity;
  return Object.keys(file).every(key => ["name", "size", "lastModified", "sha256"].includes(key)) && (file.sha256 === undefined || /^[a-f0-9]{64}$/.test(file.sha256)) && string(file.name, 1024) && file.name.length > 0 && !/[\\/\0]/.test(file.name) && Number.isSafeInteger(file.size) && file.size >= 0 && Number.isSafeInteger(file.lastModified) && file.lastModified >= 0;
}
export function validSettings(value: unknown): value is PlaybackSettings {
  if (!value || typeof value !== "object") return false;
  const settings = value as PlaybackSettings;
  return Object.keys(settings).sort().join(",") === "backward,forward,speed" && number(settings.speed) && settings.speed >= 0.25 && settings.speed <= 3 && [settings.backward, settings.forward].every(interval => Number.isInteger(interval) && interval >= 1 && interval <= 600);
}
/** `timedLimit`: the limit of all subtitles and transcripts, smaller on Android (ANDROID_TIMED_TEXT_BYTES). */
export function validateLibrary(input: unknown, timedLimit = MAX_TIMED_TEXT_BYTES): Library {
  object(input, "schemaVersion records", "tombstones");
  assert(input.schemaVersion === 1, "version");
  assert(Array.isArray(input.records));
  assert(input.records.length <= MAX_RECORDS, "size");
  const changes = new Map<string, string>();
  const registerChange = (revision: Revision, value: unknown) => { const key = canonical(value); assert(!changes.has(revision.changeId) || changes.get(revision.changeId) === key, "identity"); changes.set(revision.changeId, key); };
  if (input.tombstones !== undefined) {
    assert(Array.isArray(input.tombstones) && input.tombstones.length <= MAX_RECORDS, "size");
    const seen = new Set<string>();
    for (const marker of input.tombstones) {
      object(marker, "id kind revision deletedAt");
      assert(id(marker.id) && recordKinds.includes(marker.kind as RecordKind) && Number.isSafeInteger(marker.deletedAt) && number(marker.deletedAt));
      validateRevision(marker.revision); registerChange(marker.revision, marker);
      const signature = canonical(marker); assert(!seen.has(signature)); seen.add(signature);
    }
  }
  const kinds = new Map<string, RecordKind>();
  const variants = new Set<string>();
  const references: { target: string; allowed: RecordKind[] }[] = [];
  for (const record of input.records) {
    object(record, "id kind updatedAt value", "revision");
    if (record.revision !== undefined) validateRevision(record.revision);
    assert(id(record.id) && Number.isSafeInteger(record.updatedAt) && number(record.updatedAt));
    assert(record.id !== "playback-settings" || record.kind === "settings", "identity");
    const value = record.value;
    const reference = (target: unknown, allowed: RecordKind[]) => { assert(id(target)); references.push({ target, allowed }); };
    switch (record.kind) {
      case "recording-state":
        object(value, "mediaId trashed", "listened"); reference(value.mediaId, ["media"]); assert(typeof value.trashed === "boolean" && (value.listened === undefined || typeof value.listened === "boolean") && record.id === recordingStateId(value.mediaId as string), "identity"); break;
      case "media":
        object(value, "title mediaType file sourceId", "album author duration");
        assert(string(value.title, 4096) && string(value.mediaType, 16) && ["audio", "video"].includes(value.mediaType) && (value.file === null || validFile(value.file)));
        assert(value.album === undefined || (string(value.album, 4096) && value.album.length > 0 && value.album === value.album.trim() && !/[\r\n\u2028\u2029]/.test(value.album)));
        assert(value.author === undefined || (string(value.author, 512) && value.author.length > 0 && value.author === value.author.trim() && !/[\r\n\u2028\u2029]/.test(value.author)));
        assert(value.duration === undefined || (number(value.duration) && value.duration > 0 && value.duration <= maxMediaDuration));
        if (value.sourceId !== null) reference(value.sourceId, ["source"]);
        break;
      case "source": {
        object(value, "title url sourceType", "feed");
        assert(string(value.title, 4096) && string(value.url, 8192) && string(value.sourceType, 16) && ["video", "channel", "playlist", "site"].includes(value.sourceType));
        let url: URL;
        try { url = new URL(value.url); } catch { throw new DataError("format"); }
        assert(["http:", "https:"].includes(url.protocol) && !url.username && !url.password);
        if (value.feed !== undefined) {
          assert(["channel", "playlist"].includes(value.sourceType) && validSourceFeed(value.feed));
          reference(value.feed.playlistId, ["playlist"]);
          for (const item of value.feed.items) reference(item.mediaId, ["media"]);
        }
        break;
      }
      case "progress":
        object(value, "mediaId position duration completed"); reference(value.mediaId, ["media"]);
        assert(number(value.position) && number(value.duration) && typeof value.completed === "boolean");
        break;
      case "history":
        object(value, "mediaId startedAt endedAt from to"); reference(value.mediaId, ["media"]);
        assert(number(value.startedAt) && Number.isSafeInteger(value.startedAt) && number(value.endedAt) && Number.isSafeInteger(value.endedAt) && value.endedAt >= value.startedAt && number(value.from) && number(value.to));
        break;
      case "note":
        object(value, "targetId text time", "fragment versions"); reference(value.targetId, ["media", "source", "playlist"]); versions(value.versions);
        assert(string(value.text) && (value.time === null || number(value.time)));
        if (value.fragment !== undefined) {
          object(value.fragment, "textId start end quote"); reference(value.fragment.textId, ["text"]);
          assert(number(value.fragment.start) && number(value.fragment.end) && value.fragment.end >= value.fragment.start && string(value.fragment.quote, 50000));
        }
        break;
      case "audio-effects":
        object(value, "mediaId settings"); reference(value.mediaId, ["media"]); assert(validAudioEffects(value.settings)); break;
      case "bookmark":
        object(value, "mediaId time label"); reference(value.mediaId, ["media"]);
        assert(number(value.time) && string(value.label, 4096));
        break;
      case "segment":
        object(value, "mediaId start end label"); reference(value.mediaId, ["media"]);
        assert(number(value.start) && number(value.end) && value.end > value.start && value.end <= maxMediaDuration && string(value.label, 4096));
        break;
      case "text":
        object(value, "targetId role language original edited cues", "versions"); versions(value.versions); reference(value.targetId, value.role === "description" ? ["media", "source", "playlist"] : ["media", "source"]);
        assert(string(value.role, 16) && ["description", "comment", "subtitle", "transcript"].includes(value.role) && string(value.language, 128) && string(value.original) && (value.edited === null || string(value.edited)) && Array.isArray(value.cues) && value.cues.length <= 100000);
        for (const cue of value.cues) { object(cue, "start end text"); assert(number(cue.start) && number(cue.end) && cue.end >= cue.start && string(cue.text)); }
        break;
      case "image":
        object(value, "targetId role dataUrl"); reference(value.targetId, ["media", "source"]);
        assert(value.role === "cover" && validImageDataUrl(value.dataUrl));
        break;
      case "youtube-materials":
        object(value, "mediaId language"); reference(value.mediaId, ["media"]);
        assert(typeof value.language === "string" && /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,3}$/.test(value.language));
        break;
      case "chapter":
        object(value, "mediaId start end title"); reference(value.mediaId, ["media"]);
        assert(number(value.start) && number(value.end) && value.end >= value.start && string(value.title, 4096));
        break;
      case "playlist":
        object(value, "title mediaIds", "sourceId"); assert(string(value.title, 4096) && Array.isArray(value.mediaIds) && value.mediaIds.length <= MAX_RECORDS);
        if (value.sourceId !== undefined) reference(value.sourceId, ["source"]);
        for (const mediaId of value.mediaIds) reference(mediaId, ["media"]);
        break;
      case "settings": assert(record.id === "playback-settings" && validSettings(value)); break;
      default: throw new DataError("format");
    }
    const kind = record.kind as RecordKind;
    assert(!kinds.has(record.id) || kinds.get(record.id) === kind, "identity");
    kinds.set(record.id, kind);
    if (record.revision) registerChange(record.revision, record);
    const signature = canonical(record);
    assert(!variants.has(signature)); variants.add(signature);
  }
  for (const reference of references) assert(reference.allowed.includes(kinds.get(reference.target)!), "reference");
  // Each record is measured alone, so a large library never makes one large string here.
  let bytes = utf8Length(JSON.stringify(input.tombstones ?? [])), timedBytes = 0;
  for (const record of input.records as LibraryRecord[]) {
    if (timedText(record)) { const value = record.value as Values["text"]; timedBytes += utf8Length(value.original) + utf8Length(value.edited ?? ""); }
    else bytes += utf8Length(JSON.stringify(record));
  }
  assert(bytes <= MAX_BYTES && timedBytes <= timedLimit, "size");
  return input as Library;
}

export function validateRevision(input: unknown): asserts input is Revision {
  object(input, "changeId clock");
  assert(typeof input.changeId === "string" && /^[bd][a-f0-9]{32}-[1-9][0-9]*$/.test(input.changeId));
  assert(input.clock !== null && typeof input.clock === "object" && !Array.isArray(input.clock));
  const entries = Object.entries(input.clock as Record<string, unknown>);
  assert(entries.length > 0 && entries.length <= 128, "size");
  for (const [device, counter] of entries) assert(/^[bd][a-f0-9]{32}$/.test(device) && Number.isSafeInteger(counter) && Number(counter) > 0);
  const split = input.changeId.lastIndexOf("-");
  assert((input.clock as Record<string, number>)[input.changeId.slice(0, split)] === Number(input.changeId.slice(split + 1)));
}
