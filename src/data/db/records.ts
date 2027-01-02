import { recordingAudioEffects } from "../../audio-effects";
import { providerForFeed } from "../../sites/index";
import { feedDigest } from "../../source-feeds";
import { feedIntervals, type SourceFeed } from "../../source-feed-types";
import { cuesToSrt, type SubtitleCue } from "../../timed-text";
import { youtubeAddress } from "../../youtube-address";
import { youtubeCommentRecord } from "../../youtube-library";
import { textHash } from "../content-identity";
import { canonical, DataError, validFile, validImageDataUrl, type FileIdentity, type Library, type LibraryRecord, type PlaybackSettings, type RecordKind } from "../model";
import { recordingStateId } from "../recording-state-id";
import { cuesOf } from "../opening-facts";
import { removedChapterId } from "../removed-chapters";
import { byteText } from "./bytes";
import { codeFileName, coverFileName, fileExt, identityKey, itemCode, itemUrl, languageBit, languageId, parseSubtitleFileName, renameMedia, titleExt, type Key } from "./codes";
import { commentRow, descriptionRow, grouped, imageFile, newest, subtitleFiles, unixSeconds, wholeSeconds, type ConvertedFile, type RecordOf } from "./convert";
import { effectRows, effectSettings, type EffectRow } from "./effects";
import { appendParagraph, descriptionRecordId, noteParagraph, noteRecordId } from "../note-text";
import { memoRoles, memoText, type MemoRow } from "./memo";
import { dropTextVersion, rememberBase, subtitleOwner, textVersions } from "./versions";
import { collectionIdentity, recordingIdentity } from "./identity";
import { addHeat, heatSeconds } from "./listening";
import { deletedKinds, mediaFlags, providerIds, sourceFlags, sourceKinds, subtitleOrigins, transaction, type Sql } from "./schema";

/** The parts of a library that are not in the tables: files, settings of config.ini and the facts that only this device keeps. */
export type LibraryParts = {
  settings: PlaybackSettings;
  covers: { name: string; data: Uint8Array }[];
  subs: { name: string; text: string }[];
  /** Files of recordings on this device, by media row. */
  files?: ReadonlyMap<number, FileIdentity>;
  /** Items of a followed list whose playlist the person changed, by source record. */
  feedItems?: Record<string, SourceFeed["items"]>;
  /** Records that have no table, for example a note to a playlist. */
  other?: LibraryRecord[];
  /** The lines of a subtitle text, when the caller knows them already (opening-facts.ts). */
  cues?: (text: string) => SubtitleCue[];
};
export type LibraryChanges = { write: ConvertedFile[]; remove: { folder: ConvertedFile["folder"]; name: string }[]; feedItems: Record<string, SourceFeed["items"]>; other: LibraryRecord[] };

type MediaRow = { id: number; provider: number; code: string; url_template: string | null; ext: string; title: string; album: string | null; author: string | null; duration: number; flags: number; chain: number | null; pos: number; materials: number; changed: number; opened: number | null; heat: Uint8Array | null };
type SourceRow = { id: number; provider: number; code: string; url_template: string | null; ext: string; kind: number; title: string; flags: number; every: number; quality: number; playlist: number | null; changed: number };
type OwnerRow = { id: number; key: Key; url: string | null; prefix: string | null };
/** What the saved rows and files of each record are. */
type Places = { media: Map<string, number>; playlists: Map<string, number>; added: Map<string, number>; files: Map<string, { folder: ConvertedFile["folder"]; name: string }[]> };

const short = (value: number) => value.toString(36);
/** Seconds in the tenths that the segment table keeps. */
const tenths = (seconds: number) => Math.round(seconds * 10);
export const fileMediaId = (row: number) => `f-${short(row)}`;
export const addressMediaId = (url: string) => `m-${feedDigest(url)}`;
/** The record that keeps the position. Its ID depends only on the recording, so a saved position finds it after a restart. */
export const tableProgressId = (mediaId: string) => `p-${feedDigest(mediaId)}`;
export { descriptionRecordId, noteRecordId };

function recordingUrl(code: string, template: string | null, ext: string) {
  const url = code === "file" ? null : itemUrl(template, ext);
  return url && (youtubeAddress(url)?.url ?? url);
}
function collectionUrl(template: string | null, ext: string) {
  const url = itemUrl(template, ext)!;
  try { return providerForFeed(url).address.url; } catch { return url; }
}
/** The ID prefix of the materials that the site supplies. youtube-library.ts and sites/materials.ts own these forms. */
const materialPrefix = (code: string, ext: string, url: string | null) => url === null ? null : code === "yt" ? "yt-" + Array.from(ext, char => char.charCodeAt(0).toString(16)).join("") : `site-${feedDigest(url).slice(0, 24)}`;
/** The file facts that ext still has when this device has no file. */
function fileFromExt(ext: string, video: boolean): FileIdentity | null {
  const match = /^(.+)-(\d+)$/.exec(ext), file = match && { name: `${match[1]}.${video ? "video" : "audio"}`, size: Number(match[2]), lastModified: 0 };
  return file && file.size > 0 && validFile(file) ? file : null;
}
/** The value of a subtitle record from its files. */
function subtitleText(original: string | null, edited: string | null, lines: (text: string) => SubtitleCue[] = cuesOf) { const source = original ?? edited!; return { original: source, edited: original === null ? null : edited, cues: lines(edited ?? source) }; }
const coverUrl = (name: string, data: Uint8Array) => { const type = name.slice(name.lastIndexOf(".") + 1); return `data:image/${type === "jpg" ? "jpeg" : type};base64,${byteText.encode(data)}`; };
/** The same value with a digest in place of the content that is in a file. */
function lightValue(record: RecordOf<"image"> | RecordOf<"text">): Record<string, unknown> {
  if (record.kind === "image") { const { dataUrl, ...value } = record.value; return { ...value, digest: textHash.digest(dataUrl) }; }
  const { original, edited, cues, ...value } = record.value;
  return { ...value, digest: textHash.digest(JSON.stringify([original, edited, cues])) };
}
const isLight = (record: LibraryRecord) => "digest" in record.value;
function sameValue(saved: LibraryRecord, record: LibraryRecord) { return canonical(saved.value) === canonical(isLight(saved) && (record.kind === "image" || record.kind === "text") ? lightValue(record) : record.value); }

/** Heat has counts without dates, so each heard part of a recording becomes one span with its complete listening time. */
function heatSpans(heat: Uint8Array, mediaId: string, row: number, endedAt: number): LibraryRecord[] {
  const spans: LibraryRecord[] = [];
  for (let idx = 0; idx < heat.length; idx++) {
    if (!heat[idx]) continue;
    const first = idx;
    let count = 0;
    while (idx < heat.length && heat[idx]) count += heat[idx++];
    spans.push({ id: `h-${short(row)}-${short(first)}`, kind: "history", updatedAt: endedAt, value: { mediaId, startedAt: Math.max(0, endedAt - count * heatSeconds * 1000), endedAt, from: first * heatSeconds, to: idx * heatSeconds } });
  }
  return spans;
}
function spansHeat(spans: RecordOf<"history">[]) {
  let heat: Uint8Array = new Uint8Array();
  for (const { value } of spans) for (let times = Math.max(1, Math.round((value.endedAt - value.startedAt) / 1000 / Math.max(1, value.to - value.from))), idx = 0; idx < Math.min(255, times); idx++) heat = addHeat(heat, value.from, value.to);
  return heat;
}

/**
 * Gives the tables of shravanam.db as the library records that the application uses, and saves changed records to the tables.
 * A row that only an unfinished download uses is not a recording of the library yet: its `changed` is 0.
 * A recording with an address has the same ID on each device. IDs of other records are made from the rows, so they can change after the library is opened again.
 */
export class LibraryTables {
  private places: Places = { media: new Map(), playlists: new Map(), added: new Map(), files: new Map() };
  constructor(private sql: Sql) {}

  mediaRow(mediaId: string) { return this.places.media.get(mediaId); }
  mediaId(row: number) { for (const [mediaId, saved] of this.places.media) if (saved === row) return mediaId; return undefined; }
  /** The largest media row. The caller numbers new recordings after it. */
  lastMediaRow() { return this.sql.all<{ last: number | null }>("SELECT max(id) AS last FROM media")[0].last ?? 0; }

  load(parts: LibraryParts): Library {
    const { sql } = this, places: Places = { media: new Map(), playlists: new Map(), added: new Map(), files: new Map() };
    const records: LibraryRecord[] = [{ id: "playback-settings", kind: "settings", updatedAt: 0, value: { ...parts.settings } }];
    /** Texts that lost a conflict of the exchange on this device (versions.ts). */
    const versionsOf = (owner: string) => { const versions = textVersions(sql, owner); return versions.length ? { versions } : {}; };
    const languages = sql.all<{ id: number; code: string }>("SELECT id, code FROM lang ORDER BY id"), owners = new Map<string, { id: string; row: number; prefix: string | null; site: boolean }>();
    const recordings = new Map<number, OwnerRow & { mediaId: string; millis: number; duration: number }>();
    const rows = sql.all<MediaRow>("SELECT media.*, provider.code, provider.url_template, recent.opened, listening.heat FROM media JOIN provider ON provider.id = media.provider LEFT JOIN recent ON recent.media = media.id LEFT JOIN listening ON listening.media = media.id WHERE media.changed > 0 OR media.id NOT IN (SELECT media FROM media_file WHERE kind = 1) ORDER BY media.id");
    for (const row of rows) {
      const url = recordingUrl(row.code, row.url_template, row.ext), mediaId = url ? addressMediaId(url) : fileMediaId(row.id), millis = row.changed * 1000, video = (row.flags & mediaFlags.video) !== 0, completed = (row.flags & mediaFlags.completed) !== 0, trashed = (row.flags & mediaFlags.trashed) !== 0;
      const file = url ? null : parts.files?.get(row.id) ?? fileFromExt(row.ext, video), sourceId = url ? `s-${feedDigest(url)}` : null, prefix = materialPrefix(row.code, row.ext, url), played = row.opened === null ? millis : row.opened * 1000;
      places.media.set(mediaId, row.id);
      recordings.set(row.id, { id: row.id, key: { provider: row.provider, code: row.code, ext: row.ext }, url, prefix, mediaId, millis, duration: row.duration });
      owners.set(codeFileName(itemCode(row.code, row.ext)), { id: mediaId, row: row.id, prefix, site: row.code !== "yt" });
      // An empty source title means that the person or an earlier page read gave the recording its title, so a new page read does not replace it.
      if (url) records.push({ id: sourceId!, kind: "source", updatedAt: millis, value: { title: row.title === row.ext || row.title === url ? row.title : "", url, sourceType: row.code === "yt" ? "video" : "site" } });
      records.push({ id: mediaId, kind: "media", updatedAt: millis, value: { title: row.title, ...(row.album ? { album: row.album } : {}), ...(row.author ? { author: row.author } : {}), ...(row.duration > 0 ? { duration: row.duration } : {}), mediaType: video ? "video" : "audio", file, sourceId } });
      if (row.pos > 0 || completed || row.opened !== null || parts.files?.has(row.id)) records.push({ id: tableProgressId(mediaId), kind: "progress", updatedAt: played, value: { mediaId, position: row.pos / 10, duration: row.duration, completed: completed && row.pos === 0 } });
      if (trashed || completed && row.pos > 0) records.push({ id: recordingStateId(mediaId), kind: "recording-state", updatedAt: millis, value: { mediaId, trashed, ...(completed && row.pos > 0 ? { listened: true } : {}) } });
      if (row.chain !== null) records.push({ id: `ae-${short(row.id)}`, kind: "audio-effects", updatedAt: millis, value: { mediaId, settings: effectSettings(sql.all<EffectRow>("SELECT type, flags, params, data FROM effect WHERE chain = ? ORDER BY pos", row.chain)) } });
      if (row.heat) records.push(...heatSpans(row.heat, mediaId, row.id, played));
      for (const language of languages) if (Math.floor(row.materials / languageBit(language.id)) % 2) records.push({ id: row.code === "yt" ? `${prefix}-materials-${language.code.toLowerCase()}` : `${prefix ?? `x-${short(row.id)}`}-materials`, kind: "youtube-materials", updatedAt: millis, value: { mediaId, language: language.code } });
    }
    const recordingOf = (row: number) => recordings.get(row)!;

    for (const row of sql.all<{ media: number; time: number; label: string; added: number }>("SELECT * FROM bookmark ORDER BY media, time")) {
      const id = `b-${short(row.media)}-${short(row.time)}`;
      places.added.set(id, row.added);
      records.push({ id, kind: "bookmark", updatedAt: row.added * 1000, value: { mediaId: recordingOf(row.media).mediaId, time: row.time, label: row.label } });
    }
    for (const row of sql.all<{ media: number; start: number; stop: number; label: string; added: number; changed: number }>("SELECT * FROM segment ORDER BY media, added")) {
      const id = `ab-${short(row.media)}-${short(row.added)}`;
      places.added.set(id, row.added);
      records.push({ id, kind: "segment", updatedAt: Math.max(row.added, row.changed) * 1000, value: { mediaId: recordingOf(row.media).mediaId, start: row.start / 10, end: row.stop / 10, label: row.label } });
    }
    const chapters = grouped(sql.all<{ media: number; start: number; title: string }>("SELECT * FROM chapter ORDER BY media, start"), row => String(row.media));
    for (const list of chapters.values()) for (const [idx, { media, start, title }] of list.entries()) {
      const owner = recordingOf(media);
      records.push({ id: owner.key.code === "yt" ? `${owner.prefix}-ch-${short(start * 1000)}` : `ch-${short(media)}-${short(start)}`, kind: "chapter", updatedAt: owner.millis, value: { mediaId: owner.mediaId, start, end: Math.max(start, list[idx + 1]?.start ?? owner.duration), title } });
    }
    for (const row of sql.all<{ media: number; original: string; edited: string | null; changed: number }>("SELECT * FROM description ORDER BY media")) {
      const owner = recordingOf(row.media);
      records.push({ id: `${owner.prefix ?? `d-${short(row.media)}`}-description`, kind: "text", updatedAt: row.changed ? row.changed * 1000 : owner.millis, value: { targetId: owner.mediaId, role: "description", language: "", original: row.original, edited: row.edited, cues: [], ...versionsOf(`description:${row.media}`) } });
    }
    for (const row of sql.all<{ id: number; media: number; ext: string | null; author: string; text: string }>("SELECT * FROM comment ORDER BY id")) {
      const owner = recordingOf(row.media), own = records.filter(record => record.id === owner.mediaId || record.id === `s-${owner.mediaId.slice(2)}`);
      const known = owner.key.code === "yt" && row.ext ? youtubeCommentRecord(owner.mediaId, { id: row.ext, author: row.author, text: row.text, url: `${owner.url}&lc=${encodeURIComponent(row.ext)}` }, { schemaVersion: 1, records: own }) : null;
      records.push(known ? { ...known, updatedAt: owner.millis } : { id: `c-${short(row.id)}`, kind: "text", updatedAt: owner.millis, value: { targetId: owner.mediaId, role: "comment", language: "", original: `${row.author ? `${row.author}\n` : ""}${row.text}`, edited: null, cues: [] } });
    }

    const subtitles = new Map<string, { name: string; owner: { id: string; row: number; prefix: string | null; site: boolean }; language: string; origin: number; original: string | null; edited: string | null; names: string[] }>();
    for (const { name, text } of parts.subs) {
      const parsed = parseSubtitleFileName(name), owner = parsed && owners.get(parsed.code);
      if (!parsed || !owner) continue;
      const key = `${parsed.code}.${parsed.language}.${parsed.origin}`, saved = subtitles.get(key) ?? { name, owner, language: parsed.language, origin: parsed.origin, original: null, edited: null, names: [] };
      saved[parsed.edited ? "edited" : "original"] = text; saved.names.push(name); subtitles.set(key, saved);
    }
    for (const { owner, language, origin, original, edited, names } of subtitles.values()) {
      const whisper = origin === subtitleOrigins.whisper, supplied = !whisper && origin !== subtitleOrigins.import && owner.prefix !== null, role = whisper || supplied && owner.site ? "transcript" : "subtitle";
      const id = supplied ? `${owner.prefix}-${owner.site ? "transcript" : "sub"}-${language.toLowerCase()}` : `${whisper ? "w" : "t"}-${short(owner.row)}-${language.toLowerCase()}`;
      if (places.files.has(id)) continue;
      places.files.set(id, names.map(name => ({ folder: "subs", name })));
      records.push({ id, kind: "text", updatedAt: recordingOf(owner.row).millis, value: { targetId: owner.id, role, language, ...subtitleText(original, edited, parts.cues), ...versionsOf(subtitleOwner(names[0])) } });
    }

    const sources = sql.all<SourceRow>("SELECT source.*, provider.code, provider.url_template FROM source JOIN provider ON provider.id = source.provider ORDER BY source.id").map(row => { const url = collectionUrl(row.url_template, row.ext); return { ...row, url, sourceId: `${row.kind === sourceKinds.page ? "s" : "s-feed"}-${feedDigest(url)}` }; });
    const items = grouped(sql.all<{ playlist: number; pos: number; media: number }>("SELECT * FROM playlist_item ORDER BY playlist, pos"), row => String(row.playlist));
    const listItems = (row: number) => (items.get(String(row)) ?? []).flatMap(item => recordings.get(item.media)?.mediaId ?? []);
    const known = new Set(records.map(record => record.id));
    for (const row of sql.all<{ id: number; provider: number | null; ext: string | null; title: string; changed: number }>("SELECT * FROM playlist ORDER BY id")) {
      const feed = sources.find(source => source.playlist === row.id), source = feed ?? sources.find(item => item.provider === row.provider && item.ext === row.ext), id = feed ? `pl-feed-${feedDigest(feed.url)}` : `pl-${short(row.id)}`;
      places.playlists.set(id, row.id);
      records.push({ id, kind: "playlist", updatedAt: (row.changed || source?.changed || 0) * 1000, value: { title: row.title, mediaIds: listItems(row.id), ...(source ? { sourceId: source.sourceId } : {}) } });
    }
    // One note of each recording and playlist and the description of a playlist (memo.ts). The rows of `note` are in these notes; they are not records of their own.
    const playlistIds = new Map([...places.playlists].map(([id, row]) => [row, id]));
    for (const row of sql.all<MemoRow & { media: number | null; playlist: number | null; role: number }>("SELECT media, playlist, role, original, edited, changed FROM memo ORDER BY rowid")) {
      const targetId = row.media !== null ? recordings.get(row.media)?.mediaId : playlistIds.get(row.playlist!);
      if (!targetId) continue;
      const versions = versionsOf(row.media !== null ? `memo:media:${row.media}:${row.role}` : `memo:playlist:${row.playlist}:${row.role}`);
      if (row.role === memoRoles.note && (memoText(row) || versions.versions)) records.push({ id: noteRecordId(targetId), kind: "note", updatedAt: row.changed * 1000, value: { targetId, text: memoText(row), time: null, ...versions } });
      else if (row.role === memoRoles.description && row.playlist !== null) records.push({ id: descriptionRecordId(targetId), kind: "text", updatedAt: row.changed * 1000, value: { targetId, role: "description", language: "", original: row.original, edited: row.edited, cues: [], ...versions } });
    }
    for (const row of sources) {
      const saved = parts.feedItems?.[row.sourceId]?.filter(item => known.has(item.mediaId)) ?? (row.playlist === null ? [] : [...new Set(listItems(row.playlist))].map((mediaId, idx) => ({ mediaId, index: idx + 1 })));
      const automatic = (row.flags & sourceFlags.autoDownload) !== 0, subscription = { enabled: (row.flags & sourceFlags.subscribed) !== 0, intervalHours: (feedIntervals as readonly number[]).includes(row.every) ? row.every : 24, autoDownload: automatic ? (row.flags & sourceFlags.video) !== 0 ? "video" as const : "audio" as const : "off" as const, quality: [480, 720, 1080].includes(row.quality) ? row.quality : 720 };
      owners.set(codeFileName(itemCode(row.code, row.ext)), { id: row.sourceId, row: 0, prefix: null, site: true });
      records.push({ id: row.sourceId, kind: "source", updatedAt: row.changed * 1000, value: { title: row.title, url: row.url, sourceType: row.kind === sourceKinds.channel ? "channel" : row.kind === sourceKinds.playlist ? "playlist" : "site", ...(row.playlist === null ? {} : { feed: { subscription, playlistId: `pl-feed-${feedDigest(row.url)}`, items: saved } }) } });
    }
    for (const { name, data } of parts.covers) {
      const match = /^(.+)\.(jpg|png|webp)$/.exec(name), owner = match && owners.get(match[1]);
      if (!owner) continue;
      const id = `${owner.prefix ?? `i-${feedDigest(owner.id).slice(0, 24)}`}-cover`, dataUrl = coverUrl(name, data);
      if (places.files.has(id) || !validImageDataUrl(dataUrl)) continue;
      places.files.set(id, [{ folder: "covers", name }]);
      records.push({ id, kind: "image", updatedAt: owner.row ? recordingOf(owner.row).millis : 0, value: { targetId: owner.id, role: "cover", dataUrl } });
    }
    const present = new Set(records.map(record => record.id));
    // A note or description of a list that an earlier version kept in the private file of the device stays until the next save puts it into the tables.
    const inTables = new Set(records.flatMap(record => record.kind === "note" || record.kind === "text" && record.value.role === "description" ? [`${record.kind}\0${record.value.targetId}`] : []));
    for (const record of parts.other ?? []) if (!present.has(record.id) && (record.kind === "note" || record.kind === "text") && present.has(record.value.targetId) && !inTables.has(`${record.kind}\0${record.value.targetId}`)) records.push(record);
    this.places = places;
    return { schemaVersion: 1, records };
  }

  /** A cover or a subtitle without its content. Only a record that has a file becomes light. */
  light(record: LibraryRecord): LibraryRecord {
    if (record.kind !== "image" && record.kind !== "text" || isLight(record) || !this.places.files.has(record.id)) return record;
    return { ...record, value: lightValue(record) } as unknown as LibraryRecord;
  }
  /** Reads the content of a light record from its files again. */
  full(record: LibraryRecord, files: { bytes(folder: "covers", name: string): Uint8Array; text(folder: "subs", name: string): string }): LibraryRecord {
    if (!isLight(record)) return record;
    const { digest, ...value } = record.value as unknown as Record<string, unknown>, names = this.places.files.get(record.id)!.map(file => file.name);
    if (record.kind === "image") return { ...record, value: { ...value, dataUrl: coverUrl(names[0], files.bytes("covers", names[0])) } } as LibraryRecord;
    const read = (edited: boolean) => { const name = names.find(item => parseSubtitleFileName(item)?.edited === edited); return name === undefined ? null : files.text("subs", name); };
    return { ...record, value: { ...value, ...subtitleText(read(false), read(true)) } } as LibraryRecord;
  }

  /** IDs of recordings and lists that the person removed for all time. A followed list does not add them again. The removal marks of chapters follow them (`removedChapters`). */
  removedIds(): { id: string; kind: RecordKind; deletedAt: number }[] {
    return this.sql.all<{ code: string | null; url_template: string | null; ext: string; what: number; at: number }>("SELECT deleted.*, provider.code, provider.url_template FROM deleted LEFT JOIN provider ON provider.id = deleted.provider WHERE what IN (?, ?) AND deleted.provider IS NOT NULL", deletedKinds.media, deletedKinds.source).flatMap<{ id: string; kind: RecordKind; deletedAt: number }>(row => {
      const url = row.what === deletedKinds.media ? recordingUrl(row.code!, row.url_template, row.ext) : collectionUrl(row.url_template, row.ext), at = row.at * 1000;
      if (!url) return [];
      return row.what === deletedKinds.media ? [{ id: addressMediaId(url), kind: "media" as const, deletedAt: at }, { id: `s-${feedDigest(url)}`, kind: "source" as const, deletedAt: at }] : [{ id: `s-feed-${feedDigest(url)}`, kind: "source" as const, deletedAt: at }];
    }).concat(this.removedChapters());
  }

  /** Removal marks of chapters of the recordings in the library (`deleted.what = 6`, ext `<ext>@<start>`), also the marks that came from other devices. The interface reads them with `removedChapterStarts`, so an automatic chapter search does not add a chapter again that a person removed on any device. */
  private removedChapters(): { id: string; kind: RecordKind; deletedAt: number }[] {
    const marks = this.sql.all<{ provider: number | null; ext: string; at: number }>("SELECT provider, ext, at FROM deleted WHERE what = ?", deletedKinds.chapter);
    if (!marks.length) return [];
    const rows = new Map([...this.places.media].map(([mediaId, row]) => [row, mediaId])), media = new Map(this.sql.all<{ id: number; provider: number; ext: string }>("SELECT id, provider, ext FROM media").map(row => [`${row.provider}\0${row.ext}`, row.id]));
    return marks.flatMap(mark => {
      const split = mark.ext.lastIndexOf("@"), start = Number(mark.ext.slice(split + 1)), row = split > 0 ? media.get(`${mark.provider}\0${mark.ext.slice(0, split)}`) : undefined, mediaId = row === undefined ? undefined : rows.get(row);
      return mediaId && Number.isSafeInteger(start) && start >= 0 ? [{ id: removedChapterId(mediaId, start), kind: "chapter" as const, deletedAt: mark.at * 1000 }] : [];
    });
  }

  /** Items of followed lists of a converted library, with the present IDs. Only a list whose playlist the person changed needs them. */
  feedItems(library: Library, media: ReadonlyMap<string, number>): Record<string, SourceFeed["items"]> {
    const present = new Map([...this.places.media].map(([mediaId, row]) => [row, mediaId])), playlists = new Map(library.records.flatMap(record => record.kind === "playlist" ? [[record.id, record.value.mediaIds] as const] : []));
    return Object.fromEntries(library.records.flatMap(record => {
      if (record.kind !== "source" || !record.value.feed || canonical(record.value.feed.items.map(item => item.mediaId)) === canonical(playlists.get(record.value.feed.playlistId))) return [];
      return [[`s-feed-${feedDigest(record.value.url)}`, record.value.feed.items.flatMap(item => { const mediaId = present.get(media.get(item.mediaId) ?? 0); return mediaId ? [{ ...item, mediaId }] : []; })]];
    }));
  }

  /** Saves the difference between two states of the library in one transaction. `finish` runs before its end: the platform writes the new files there. The caller removes the old files after it. */
  save(before: Library, after: Library, finish?: (changes: LibraryChanges, mediaRow: (mediaId: string) => number | undefined) => void): LibraryChanges {
    const { sql } = this, places: Places = { media: new Map(this.places.media), playlists: new Map(this.places.playlists), added: new Map(this.places.added), files: new Map(this.places.files) };
    const first = (library: Library) => { const map = new Map<string, LibraryRecord>(); for (const record of library.records) if (!map.has(record.id)) map.set(record.id, record); return map; };
    const old = first(before), now = first(after), records = [...now.values()];
    const changed = records.filter(record => { const saved = old.get(record.id); return saved !== record && (!saved || !sameValue(saved, record)); }), removed = [...old.values()].filter(record => !now.has(record.id));
    const result: LibraryChanges = { write: [], remove: [], feedItems: {}, other: [] };
    const ofKind = <Kind extends RecordKind>(kind: Kind) => records.filter((record): record is RecordOf<Kind> => record.kind === kind);
    const rowId = () => sql.all<{ id: number }>("SELECT last_insert_rowid() AS id")[0].id;
    const medias = new Map(ofKind("media").map(record => [record.id, record])), sources = new Map(ofKind("source").map(record => [record.id, record]));
    const usedSources = new Map(ofKind("media").flatMap(record => record.value.sourceId === null ? [] : [[record.value.sourceId, record.id] as const]));
    /** Texts and covers of the address of a recording belong to the recording. */
    const recordingId = (target: string) => medias.has(target) ? target : usedSources.get(target);
    const kindOf = (source: RecordOf<"source">) => source.value.sourceType === "channel" ? sourceKinds.channel : source.value.sourceType === "playlist" ? sourceKinds.playlist : sourceKinds.page;
    const ownSource = (source: RecordOf<"source"> | undefined) => !!source && !usedSources.has(source.id) && source.value.sourceType !== "video";
    const sourceKey = (source: RecordOf<"source">) => identityKey(sql, collectionIdentity(source.value.url, kindOf(source)));
    const keyOf = (row: number) => sql.all<Key>("SELECT media.provider, provider.code, media.ext FROM media JOIN provider ON provider.id = media.provider WHERE media.id = ?", row)[0];
    // The clocks of the devices can differ. A change of a row that another device made is always later than that row.
    const later = (millis: number, saved = 0) => Math.max(unixSeconds(millis), saved + 1);
    /**
     * Writes the note (`role` note) or the description of a list (`role` description) of one owner from its records. A removed note keeps its row with an empty text, so other devices remove it too.
     * An unchanged text keeps its date, so a save without a change makes no conflict on other devices.
     */
    /** A change of the person: the text before it is the base of the next exchange, and a kept version equal to the new text was taken back (versions.ts). */
    function keepBase(owner: string, before: string, next: string) { rememberBase(sql, owner, before); dropTextVersion(sql, owner, next); }
    function writeMemo(column: "media" | "playlist", row: number, role: number, items: (RecordOf<"note"> | RecordOf<"text">)[]) {
      const saved = sql.all<MemoRow>(`SELECT original, edited, changed FROM memo WHERE ${column} = ? AND role = ?`, row, role)[0];
      let original = "", edited: string | null = null;
      if (role === memoRoles.note) edited = joinNotes(items as RecordOf<"note">[]);
      else if (items.length) ({ original, edited } = descriptionRow(items as RecordOf<"text">[]));
      if (saved ? saved.original === original && saved.edited === edited : !items.length) return;
      keepBase(`memo:${column}:${row}:${role}`, saved ? memoText(saved) : "", role === memoRoles.note ? edited ?? "" : edited ?? original);
      const updatedAt = items.length ? Math.max(...items.map(item => item.updatedAt)) : Date.now();
      sql.run(`INSERT INTO memo (${column}, role, original, edited, changed) VALUES (?, ?, ?, ?, ?) ON CONFLICT (${column}, role) DO UPDATE SET original = excluded.original, edited = excluded.edited, changed = excluded.changed`, row, role, original, edited, later(updatedAt, saved?.changed));
    }
    const remember = (provider: number | null, ext: string, what: number, changed: number) => sql.run("INSERT INTO deleted VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET at = excluded.at", provider, ext, what, later(Date.now(), changed));
    const deletedAt = (provider: number | null, ext: string, what: number) => sql.all<{ at: number }>("SELECT at FROM deleted WHERE provider IS ? AND ext = ? AND what = ?", provider, ext, what)[0]?.at ?? 0;
    const forget = (provider: number | null, ext: string, what: number) => sql.run("DELETE FROM deleted WHERE provider IS ? AND ext = ? AND what = ?", provider, ext, what);
    /** Recordings with a change of one of these kinds. */
    const touched = (...kinds: RecordKind[]) => new Set([...changed, ...removed].filter(record => kinds.includes(record.kind)).flatMap(record => { const value = record.value as { mediaId?: string; targetId?: string }, mediaId = record.kind === "media" ? record.id : recordingId(value.mediaId ?? value.targetId ?? ""); return mediaId && medias.has(mediaId) ? [mediaId] : []; }));
    const of = <Kind extends RecordKind>(kind: Kind) => grouped(ofKind(kind), record => { const value = record.value as { mediaId?: string; targetId?: string }; return value.mediaId ?? recordingId(value.targetId ?? "") ?? ""; });

    transaction(sql, () => {
      for (const record of removed) if (record.kind === "media") {
        const row = places.media.get(record.id);
        if (row === undefined) continue;
        const { provider, ext } = keyOf(row);
        remember(provider, ext, deletedKinds.media, sql.all<{ changed: number }>("SELECT changed FROM media WHERE id = ?", row)[0].changed);
        sql.run("DELETE FROM effect_chain WHERE name IS NULL AND id = (SELECT chain FROM media WHERE id = ?)", row);
        sql.run("DELETE FROM media WHERE id = ?", row);
        places.media.delete(record.id);
      }
      const states = of("recording-state"), positions = of("progress"), effects = of("audio-effects"), renamed = new Set<string>();
      for (const mediaId of touched("media", "recording-state", "progress", "audio-effects")) {
        const record = medias.get(mediaId)!, source = record.value.sourceId === null ? undefined : sources.get(record.value.sourceId), { file } = record.value, saved = old.get(mediaId);
        const position = newest(positions.get(mediaId) ?? []), state = states.get(mediaId)?.[0], effect = effects.get(mediaId)?.[0];
        let row = places.media.get(mediaId);
        const freeTitle = () => { const base = titleExt(record.value.title); let ext = base; for (let idx = 2; sql.all("SELECT id FROM media WHERE provider = ? AND ext = ?", providerIds.file, ext).length; idx++) ext = `${base}-${idx}`; return ext; };
        const moved = row === undefined || saved?.kind === "media" && (saved.value.sourceId !== record.value.sourceId || !source && canonical(saved.value.file) !== canonical(file));
        const key: Key = !moved ? keyOf(row!) : source ? identityKey(sql, recordingIdentity(source.value.url)) : file ? { provider: providerIds.file, code: "file", ext: fileExt(file.name, file.size) } : row === undefined ? { provider: providerIds.file, code: "file", ext: freeTitle() } : keyOf(row);
        const edited = Math.max(record.updatedAt, position?.updatedAt ?? 0, state?.updatedAt ?? 0, effect?.updatedAt ?? 0);
        if (row === undefined) {
          row = sql.all<{ id: number }>("SELECT id FROM media WHERE provider = ? AND ext = ?", key.provider, key.ext)[0]?.id;
          if (row !== undefined && [...places.media.values()].includes(row)) throw new DataError("identity");
          if (row === undefined) {
            const number = /^f-([0-9a-z]+)$/.exec(mediaId), wanted = number ? Number.parseInt(number[1], 36) : 0, free = wanted > 0 && Number.isSafeInteger(wanted) && !sql.all("SELECT id FROM media WHERE id = ?", wanted).length;
            sql.run("INSERT INTO media (id, provider, ext, title) VALUES (?, ?, ?, ?)", free ? wanted : null, key.provider, key.ext, record.value.title);
            row = rowId();
          }
          places.media.set(mediaId, row);
        }
        const kept = sql.all<{ title: string; flags: number; changed: number }>("SELECT title, flags, changed FROM media WHERE id = ?", row)[0], change = Math.max(later(edited, kept.changed), deletedAt(key.provider, key.ext, deletedKinds.media));
        forget(key.provider, key.ext, deletedKinds.media);
        if (moved) { const previous = keyOf(row); if (previous.provider !== key.provider || previous.ext !== key.ext) { renameMedia(sql, row, key.provider, key.ext, change); renamed.add(mediaId); } }
        const flags = ((state?.value.listened ?? position?.value.completed ?? false) ? mediaFlags.completed : 0) | (record.value.mediaType === "video" ? mediaFlags.video : 0) | (state?.value.trashed ? mediaFlags.trashed : 0);
        const untouched = !position?.value.position && !(flags & (mediaFlags.completed | mediaFlags.trashed)) && !record.value.album && !record.value.author && !effect && (kept.changed === 0 || (kept.flags & mediaFlags.untouched) !== 0 && kept.title === record.value.title);
        sql.run("UPDATE media SET title = ?, album = ?, author = ?, duration = ?, flags = ?, pos = ?, changed = ? WHERE id = ?", record.value.title, record.value.album ?? null, record.value.author ?? null, Math.round(position?.value.duration || record.value.duration || 0), flags | (untouched ? mediaFlags.untouched : 0), Math.round((position?.value.position ?? 0) * 10), change, row);
      }
      for (const mediaId of touched("audio-effects")) {
        const row = places.media.get(mediaId)!, settings = recordingAudioEffects(effects.get(mediaId) ?? [], mediaId), rows = settings ? effectRows(settings) : [];
        sql.run("DELETE FROM effect_chain WHERE name IS NULL AND id = (SELECT chain FROM media WHERE id = ?)", row);
        if (!rows.length) continue;
        sql.run("INSERT INTO effect_chain (name, changed) VALUES (NULL, ?)", unixSeconds(effects.get(mediaId)![0].updatedAt));
        const chain = rowId();
        rows.forEach((item, idx) => sql.run("INSERT INTO effect VALUES (?, ?, ?, ?, ?, ?)", chain, idx + 1, item.type, item.flags, item.params, item.data));
        sql.run("UPDATE media SET chain = ? WHERE id = ?", chain, row);
      }

      const histories = of("history");
      for (const mediaId of touched("history")) {
        const row = places.media.get(mediaId)!, shortened = removed.some(record => record.kind === "history" && record.value.mediaId === mediaId);
        let heat = shortened ? new Uint8Array() as Uint8Array : sql.all<{ heat: Uint8Array }>("SELECT heat FROM listening WHERE media = ?", row)[0]?.heat ?? new Uint8Array();
        if (shortened) heat = spansHeat(histories.get(mediaId) ?? []);
        // A span grows while the recording plays, so only its new part is added.
        else for (const record of changed) if (record.kind === "history" && record.value.mediaId === mediaId) { const saved = old.get(record.id); heat = saved?.kind === "history" ? addHeat(heat, saved.value.to, record.value.to) : addHeat(heat, record.value.from, record.value.to); }
        sql.run("INSERT INTO listening VALUES (?, ?, x'') ON CONFLICT (media) DO UPDATE SET heat = excluded.heat", row, heat);
      }
      const bookmarks = of("bookmark");
      for (const mediaId of touched("bookmark")) {
        const row = places.media.get(mediaId)!, { provider, ext } = keyOf(row), times = new Set<number>();
        const previous = new Map(sql.all<{ time: number; label: string; changed: number }>("SELECT time, label, changed FROM bookmark WHERE media = ?", row).map(item => [item.time, item]));
        sql.run("DELETE FROM bookmark WHERE media = ?", row);
        for (const record of bookmarks.get(mediaId) ?? []) {
          const time = wholeSeconds(record.value.time);
          if (!places.added.has(record.id)) places.added.set(record.id, unixSeconds(record.updatedAt));
          const saved = previous.get(time), added = places.added.get(record.id)!, changed = saved ? saved.label === record.value.label ? saved.changed : later(record.updatedAt, saved.changed) : Math.max(added, deletedAt(provider, `${ext}@${time}`, deletedKinds.bookmark));
          sql.run("INSERT INTO bookmark VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET label = CASE WHEN label = '' THEN excluded.label WHEN excluded.label = '' THEN label ELSE label || ' / ' || excluded.label END", row, time, record.value.label, added, changed);
          times.add(time); forget(provider, `${ext}@${time}`, deletedKinds.bookmark);
        }
        for (const { time, changed } of previous.values()) if (!times.has(time)) remember(provider, `${ext}@${time}`, deletedKinds.bookmark, changed);
      }
      const segments = of("segment");
      for (const mediaId of touched("segment")) {
        const row = places.media.get(mediaId)!, { provider, ext } = keyOf(row), used = new Set<number>(), previous = new Map(sql.all<{ start: number; stop: number; label: string; added: number; changed: number }>("SELECT start, stop, label, added, changed FROM segment WHERE media = ?", row).map(item => [item.added, item]));
        sql.run("DELETE FROM segment WHERE media = ?", row);
        for (const record of segments.get(mediaId) ?? []) {
          let added = places.added.get(record.id) ?? unixSeconds(record.updatedAt);
          while (used.has(added)) added++;
          used.add(added); places.added.set(record.id, added);
          const start = tenths(record.value.start), stop = tenths(record.value.end), saved = previous.get(added), mark = `${ext}@${added}`;
          const same = saved && saved.start === start && saved.stop === stop && saved.label === record.value.label;
          sql.run("INSERT INTO segment (media, start, stop, label, added, changed) VALUES (?, ?, ?, ?, ?, ?)", row, start, stop, record.value.label, added, same ? saved.changed : saved ? later(record.updatedAt, saved.changed) : Math.max(added, deletedAt(provider, mark, deletedKinds.segment)));
          forget(provider, mark, deletedKinds.segment);
        }
        for (const { added, changed } of previous.values()) if (!used.has(added)) remember(provider, `${ext}@${added}`, deletedKinds.segment, changed);
      }
      // One note for each recording (memo.ts). Several note records of one recording, for example from an import, become paragraphs of that note.
      const notes = of("note");
      for (const mediaId of touched("note")) writeMemo("media", places.media.get(mediaId)!, memoRoles.note, notes.get(mediaId) ?? []);
      const chapters = of("chapter");
      for (const mediaId of touched("chapter")) {
        const row = places.media.get(mediaId)!, { provider, ext } = keyOf(row), starts = new Set<number>(), previous = new Map(sql.all<{ start: number; title: string; changed: number }>("SELECT start, title, changed FROM chapter WHERE media = ?", row).map(item => [item.start, item]));
        sql.run("DELETE FROM chapter WHERE media = ?", row);
        for (const { value, updatedAt } of chapters.get(mediaId) ?? []) {
          const start = wholeSeconds(value.start), saved = previous.get(start), mark = `${ext}@${start}`;
          // The site supplies the same chapters to each device, so only a later edit has a date.
          sql.run("INSERT OR IGNORE INTO chapter VALUES (?, ?, ?, ?)", row, start, value.title, saved ? saved.title === value.title ? saved.changed : later(updatedAt, saved.changed) : deletedAt(provider, mark, deletedKinds.chapter));
          starts.add(start); forget(provider, mark, deletedKinds.chapter);
        }
        for (const { start, changed } of previous.values()) if (!starts.has(start)) remember(provider, `${ext}@${start}`, deletedKinds.chapter, changed);
      }
      const materials = of("youtube-materials");
      for (const mediaId of touched("youtube-materials")) sql.run("UPDATE media SET materials = ? WHERE id = ?", [...new Set((materials.get(mediaId) ?? []).map(record => languageBit(languageId(sql, record.value.language))))].reduce((sum, bit) => sum + bit, 0), places.media.get(mediaId)!);
      const texts = of("text");
      for (const mediaId of touched("text")) {
        const row = places.media.get(mediaId)!, own = texts.get(mediaId) ?? [], descriptions = own.filter(record => record.value.role === "description"), comments = own.filter(record => record.value.role === "comment");
        const oldDescription = sql.all<{ original: string; edited: string | null; changed: number }>("SELECT original, edited, changed FROM description WHERE media = ?", row)[0], oldComments = sql.all<{ ext: string | null; text: string; changed: number }>("SELECT ext, text, changed FROM comment WHERE media = ?", row);
        sql.run("DELETE FROM description WHERE media = ?", row);
        if (descriptions.length) {
          const { original, edited } = descriptionRow(descriptions), updatedAt = Math.max(...descriptions.map(item => item.updatedAt));
          if (oldDescription && (oldDescription.original !== original || oldDescription.edited !== edited)) keepBase(`description:${row}`, oldDescription.edited ?? oldDescription.original, edited ?? original);
          // 0 means the text of the site without an edit. It never replaces an edited text of another device.
          sql.run("INSERT INTO description VALUES (?, ?, ?, ?)", row, original, edited, oldDescription ? oldDescription.original === original && oldDescription.edited === edited ? oldDescription.changed : later(updatedAt, oldDescription.changed) : edited === null ? 0 : unixSeconds(updatedAt));
        }
        sql.run("DELETE FROM comment WHERE media = ?", row);
        for (const record of comments) {
          const { ext, author, text } = commentRow(record), saved = oldComments.find(item => ext === null ? item.ext === null && item.text === text : item.ext === ext);
          sql.run("INSERT OR IGNORE INTO comment (media, ext, author, text, posted, changed) VALUES (?, ?, ?, ?, NULL, ?)", row, ext, author, text, saved ? saved.text === text ? saved.changed : later(record.updatedAt, saved.changed) : 0);
        }
      }

      const playlists = ofKind("playlist"), playlistOwner = (playlist: RecordOf<"playlist">) => { const source = playlist.value.sourceId === undefined ? undefined : sources.get(playlist.value.sourceId); return source && ownSource(source) ? source : [...sources.values()].find(item => item.value.feed?.playlistId === playlist.id); };
      for (const record of removed) if (record.kind === "playlist") {
        const row = places.playlists.get(record.id);
        if (row === undefined) continue;
        const { provider, ext, title, changed: date } = sql.all<{ provider: number | null; ext: string | null; title: string; changed: number }>("SELECT provider, ext, title, changed FROM playlist WHERE id = ?", row)[0];
        remember(provider, ext ?? title, deletedKinds.playlist, date);
        sql.run("DELETE FROM playlist WHERE id = ?", row);
        places.playlists.delete(record.id);
      }
      for (const playlist of playlists) {
        if (!changed.includes(playlist)) continue;
        const source = playlistOwner(playlist), key = source && sourceKey(source);
        let row = places.playlists.get(playlist.id), date = unixSeconds(playlist.updatedAt);
        if (row === undefined) {
          const free = key && !sql.all("SELECT id FROM playlist WHERE provider = ? AND ext = ?", key.provider, key.ext).length;
          sql.run("INSERT INTO playlist (provider, ext, title) VALUES (?, ?, ?)", free ? key.provider : null, free ? key.ext : null, playlist.value.title);
          row = rowId(); places.playlists.set(playlist.id, row);
        } else {
          const saved = sql.all<{ provider: number | null; title: string; changed: number }>("SELECT provider, title, changed FROM playlist WHERE id = ?", row)[0];
          date = later(playlist.updatedAt, saved.changed);
          // Other devices know an own playlist by its title only, so a new title is a new playlist there and the old one is removed.
          if (saved.provider === null && saved.title !== playlist.value.title && sql.all("SELECT id FROM playlist WHERE provider IS NULL AND title = ?", saved.title).length === 1) remember(null, saved.title, deletedKinds.playlist, saved.changed);
          sql.run("UPDATE playlist SET title = ? WHERE id = ?", playlist.value.title, row);
        }
        const named = sql.all<{ provider: number | null; ext: string | null }>("SELECT provider, ext FROM playlist WHERE id = ?", row)[0], name = named.ext ?? playlist.value.title;
        sql.run("UPDATE playlist SET changed = ? WHERE id = ?", Math.max(date, deletedAt(named.provider, name, deletedKinds.playlist)), row);
        forget(named.provider, name, deletedKinds.playlist);
        sql.run("DELETE FROM playlist_item WHERE playlist = ?", row);
        playlist.value.mediaIds.forEach((mediaId, idx) => sql.run("INSERT INTO playlist_item VALUES (?, ?, ?)", row!, idx + 1, places.media.get(mediaId)!));
      }
      for (const record of removed) if (record.kind === "source" && record.value.sourceType !== "video") {
        const { provider, ext } = sourceKey(record);
        const saved = sql.all<{ changed: number }>("SELECT changed FROM source WHERE provider = ? AND ext = ?", provider, ext)[0];
        if (!saved) continue;
        remember(provider, ext, deletedKinds.source, saved.changed);
        sql.run("DELETE FROM source WHERE provider = ? AND ext = ?", provider, ext);
      }
      for (const source of sources.values()) {
        if (!changed.includes(source) || !ownSource(source)) continue;
        const { provider, ext } = sourceKey(source), { feed } = source.value, subscription = feed?.subscription, saved = sql.all<SourceRow>("SELECT * FROM source WHERE provider = ? AND ext = ?", provider, ext)[0];
        const flags = (subscription && subscription.autoDownload !== "off" ? sourceFlags.autoDownload : 0) | (subscription?.autoDownload === "video" ? sourceFlags.video : 0) | (subscription?.enabled ? sourceFlags.subscribed : 0);
        const every = subscription?.intervalHours ?? 24, quality = subscription?.quality ?? 720;
        // New entries of a list are not a change of its settings.
        const date = saved ? saved.title === source.value.title && saved.flags === flags && saved.every === every && saved.quality === quality ? saved.changed : later(source.updatedAt, saved.changed) : Math.max(unixSeconds(source.updatedAt), deletedAt(provider, ext, deletedKinds.source));
        sql.run("INSERT INTO source (provider, ext, kind, title, flags, every, quality, playlist, changed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (provider, ext) DO UPDATE SET kind = excluded.kind, title = excluded.title, flags = excluded.flags, every = excluded.every, quality = excluded.quality, playlist = excluded.playlist, changed = excluded.changed", provider, ext, kindOf(source), source.value.title, flags, every, quality, feed ? places.playlists.get(feed.playlistId) ?? null : null, date);
        forget(provider, ext, deletedKinds.source);
      }
      // The note and the description of a list (memo.ts). A followed list keeps them on its playlist, also when a record names its source.
      const listOf = (target: string) => places.playlists.has(target) ? target : sources.get(target)?.value.feed?.playlistId;
      const listText = (record: LibraryRecord): record is RecordOf<"note"> | RecordOf<"text"> => (record.kind === "note" || record.kind === "text" && record.value.role === "description") && recordingId(record.value.targetId) === undefined && places.playlists.has(listOf(record.value.targetId) ?? "");
      for (const [role, kind] of [[memoRoles.note, "note"], [memoRoles.description, "text"]] as const) {
        const items = grouped(records.filter(record => record.kind === kind && listText(record)) as (RecordOf<"note"> | RecordOf<"text">)[], record => listOf(record.value.targetId)!);
        const touchedLists = new Set([...changed, ...removed].flatMap(record => record.kind === kind && (record.kind === "note" || record.kind === "text" && record.value.role === "description") ? [listOf(record.value.targetId) ?? ""] : []));
        for (const id of new Set([...touchedLists, ...items.keys()])) {
          const row = places.playlists.get(id);
          // A list text of an earlier version from the private file of the device goes into the tables at the first save.
          if (row === undefined || !touchedLists.has(id) && sql.all("SELECT 1 FROM memo WHERE playlist = ? AND role = ?", row, role).length) continue;
          writeMemo("playlist", row, role, items.get(id) ?? []);
        }
      }
      for (const source of sources.values()) {
        const playlist = source.value.feed && playlists.find(item => item.id === source.value.feed!.playlistId);
        if (playlist && ownSource(source) && canonical(source.value.feed!.items) !== canonical(playlist.value.mediaIds.map((mediaId, idx) => ({ mediaId, index: idx + 1 })))) result.feedItems[source.id] = source.value.feed!.items;
      }

      const fileRecords = records.filter((record): record is RecordOf<"text"> | RecordOf<"image"> => record.kind === "image" || record.kind === "text" && (record.value.role === "subtitle" || record.value.role === "transcript"));
      for (const record of [...removed, ...fileRecords.filter(item => changed.includes(item) || renamed.has(recordingId(item.value.targetId) ?? ""))]) { result.remove.push(...(places.files.get(record.id) ?? [])); places.files.delete(record.id); }
      const names = new Set([...places.files.values()].flat().map(file => file.name));
      for (const record of fileRecords) {
        if (places.files.has(record.id)) continue;
        const mediaId = recordingId(record.value.targetId), source = sources.get(record.value.targetId), key = mediaId ? keyOf(places.media.get(mediaId)!) : ownSource(source) ? sourceKey(source!) : null;
        if (!key || record.kind === "text" && !mediaId) continue;
        let files: ConvertedFile[];
        if (record.kind === "image") { const { type, data } = imageFile(record.value.dataUrl); files = [{ folder: "covers", name: coverFileName(itemCode(key.code, key.ext), type), data }]; }
        else files = subtitleFiles(record, key, name => names.has(name));
        for (const file of files) { names.add(file.name); if (file.folder === "subs" && typeof file.data === "string") dropTextVersion(sql, subtitleOwner(file.name), file.data); }
        result.write.push(...files);
        places.files.set(record.id, files.map(({ folder, name }) => ({ folder, name })));
      }
      result.remove = result.remove.filter(file => !result.write.some(item => item.folder === file.folder && item.name === file.name));
      result.other = homelessRecords(after, target => recordingId(target) !== undefined).filter(record => !listText(record));
      finish?.(result, mediaId => places.media.get(mediaId));
    });
    this.places = places;
    return result;
  }
}

/** The text of one note from its records. One record without a time and a quote is the note as it is; other records, for example of an earlier archive, become paragraphs (memo.ts). */
function joinNotes(items: RecordOf<"note">[]) {
  if (items.length === 1 && items[0].value.time === null && !items[0].value.fragment) return items[0].value.text;
  const place = (item: RecordOf<"note">) => item.value.time ?? item.value.fragment?.start ?? -1;
  return [...items].sort((first, second) => place(first) - place(second) || first.id.localeCompare(second.id)).reduce((text, item) => appendParagraph(text, noteParagraph(place(item) < 0 ? null : place(item), item.value.fragment?.quote ?? null, item.value.text)), "");
}
/** Notes and texts that belong to a list and not to a recording, other than the note and the description of a list. The tables have no place for them, so the device keeps them in a private file. */
export function homelessRecords(library: Library, recording: (target: string) => boolean) {
  return library.records.filter(record => (record.kind === "note" || record.kind === "text") && !recording(record.value.targetId));
}
/** Removes the contents of the library before another copy of it is converted into the tables. Recordings keep their rows, so the queue, the files and the recent list stay. */
export function clearLibrary(sql: Sql) {
  for (const table of ["bookmark", "segment", "note", "description", "comment", "chapter", "memo", "memo_fold", "playlist", "source", "deleted", "renamed"]) sql.exec(`DELETE FROM ${table}`);
  // One statement in each call: the Android engine runs only the first statement of a line.
  sql.exec("DELETE FROM effect_chain WHERE name IS NULL");
  sql.exec("UPDATE listening SET heat = x''");
  sql.exec("UPDATE media SET album = NULL, author = NULL, flags = 0, pos = 0, materials = 0, changed = 0");
}

/** Gives a restored library the present date, so an older state of another device does not replace it. The person chose this state, so no recording in it is `untouched`. */
export function touchLibrary(sql: Sql, millis: number) {
  for (const table of ["media", "playlist", "source", "bookmark", "segment", "note", "chapter", "comment", "memo"]) sql.run(`UPDATE ${table} SET changed = max(changed + 1, ?) ${table === "media" ? "WHERE changed > 0" : ""}`, unixSeconds(millis));
  sql.run("UPDATE description SET changed = max(changed + 1, ?) WHERE edited IS NOT NULL", unixSeconds(millis));
  sql.run("UPDATE media SET flags = flags & ~?", mediaFlags.untouched);
}

/** Values in the steps that the tables keep, so a record is the same before and after the library is opened again. */
export function tableRecord(record: LibraryRecord): LibraryRecord {
  switch (record.kind) {
    case "progress": return { ...record, value: { ...record.value, position: Math.round(record.value.position * 10) / 10, duration: Math.round(record.value.duration) } };
    case "bookmark": return { ...record, value: { ...record.value, time: wholeSeconds(record.value.time) } };
    case "chapter": return { ...record, value: { ...record.value, start: wholeSeconds(record.value.start), end: Math.max(wholeSeconds(record.value.start), record.value.end) } };
    case "segment": return { ...record, value: { ...record.value, start: tenths(record.value.start) / 10, end: tenths(record.value.end) / 10 } };
    case "note": return { ...record, value: { ...record.value, time: record.value.time === null ? null : wholeSeconds(record.value.time) } };
    default: return record;
  }
}
