import { recordingAudioEffects, type AudioEffectsSettings, defaultAudioEffects } from "../../audio-effects";
import { cuesToSrt, parseSubtitles } from "../../timed-text";
import { savedCommentEditorText } from "../../youtube-library";
import { canonical, maxMediaDuration, type Library, type LibraryRecord, type PlaybackSettings, type RecordKind } from "../model";
import { byteText } from "./bytes";
import { coverFileName, fileExt, identityKey, itemCode, languageBit, languageId, providerId, subtitleFileName, titleExt, type CoverType, type Key } from "./codes";
import { effectRows } from "./effects";
import { collectionIdentity, recordingIdentity, type Identity } from "./identity";
import { addHeat, encodeSleeps, mergeHeat, mergeSleeps } from "./listening";
import { foldLegacyNotes } from "./memo";
import { deletedKinds, mediaFlags, sourceFlags, sourceKinds, subtitleOrigins, type Sql } from "./schema";

/** Facts of this device that the library records do not contain. All keys are recording IDs of the library. */
/** `prefer` selects the side that wins for a recording that both sides have. Without it the later change wins. */
export type ConvertOptions = { previous?: Library | null; progressIds?: ReadonlySet<string>; sleeps?: Record<string, number[]>; tapeRates?: Record<string, number>; prefer?: "saved" | "incoming"; /** For the move of an old library: a record that cannot be converted goes to `skipped` and the others move. Without it an error stops the work. */ keepGoing?: boolean };
export type ConvertedFile = { folder: "covers" | "subs"; name: string; data: Uint8Array | string };
export type SkippedRecord = { id: string; kind: RecordKind; reason: "variant" | "no-place" | "no-key" | "damaged-text" | "same-name" | "failed" };
export type ConvertResult = { media: Map<string, number>; settings: PlaybackSettings | null; files: ConvertedFile[]; skipped: SkippedRecord[]; /** Comments that moved with their link in the text, because it does not name a comment. */ withoutCommentId: number };

export type RecordOf<Kind extends RecordKind> = Extract<LibraryRecord, { kind: Kind }>;
type MediaRow = { id: number; title: string; album: string | null; author: string | null; duration: number; flags: number; chain: number | null; pos: number; changed: number };

export const unixSeconds = (millis: number) => Math.floor(millis / 1000);
/** Whole seconds of a position. The small margin keeps 609.98 at 610. */
export const wholeSeconds = (value: number) => Math.floor(Math.min(value, maxMediaDuration) + 0.05);
export const newest = <Kind extends RecordKind>(records: RecordOf<Kind>[]) => records.reduce<RecordOf<Kind> | undefined>((best, record) => !best || record.updatedAt > best.updatedAt ? record : best, undefined);
export function grouped<Item>(items: Item[], key: (item: Item) => string) {
  const groups = new Map<string, Item[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}
const visibleText = (record: RecordOf<"text">) => record.value.edited ?? record.value.original;

export function imageFile(dataUrl: string): { type: CoverType; data: Uint8Array } {
  const [, type, base64] = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(dataUrl)!;
  return { type: type === "jpeg" ? "jpg" : type as CoverType, data: byteText.decode(base64) };
}
/** Subtitles that the site supplied, that the person imported, or that whisper.cpp made. The old record IDs are the only sign of this. */
export function subtitleOrigin(record: RecordOf<"text">) {
  if (/^(?:yt|site)-/.test(record.id)) return subtitleOrigins.source;
  return record.value.role === "transcript" ? subtitleOrigins.whisper : subtitleOrigins.import;
}
/** One description row for all description records of a recording. */
export function descriptionRow(items: RecordOf<"text">[]) {
  // The old library can hold the same description two times, one of them edited. The unedited copy then adds nothing.
  const replaced = new Set(items.filter(item => item.value.edited !== null).map(item => item.value.original));
  const visible = [...new Set(items.filter(item => item.value.edited !== null || !replaced.has(item.value.original)).map(visibleText))];
  return { original: items[0].value.original, edited: visible.length > 1 || visible[0] !== items[0].value.original ? visible.join("\n\n") : null };
}
/** The ID in the link of a comment, or null for any other address. */
function commentId(address: string) { try { return new URL(address).searchParams.get("lc") || null; } catch { return null; } }
export function commentRow(record: RecordOf<"text">) {
  const address = /\n\n(https:\/\/\S+)$/.exec(record.value.original)?.[1], ext = address ? commentId(address) : null, visible = visibleText(record);
  // Only the link to the comment itself has a column. Any other link is a part of the text.
  const body = ext && visible.endsWith(`\n\n${address}`) ? visible.slice(0, -address!.length - 2) : visible, { author, body: text } = savedCommentEditorText(body, body);
  return { ext, author: author ?? "", text, unknownLink: address !== undefined && !ext };
}
/** Files of one subtitle record: the source text, and the text that the person edited. A second record of the same language gets a number, so no text is lost. */
export function subtitleFiles(record: RecordOf<"text">, key: Key, taken: (name: string) => boolean): ConvertedFile[] {
  const language = /^[A-Za-z0-9-]+$/.test(record.value.language) ? record.value.language : "und", origin = subtitleOrigin(record);
  let used = language;
  for (let idx = 2; [false, true].some(edited => taken(subtitleFileName(key.code, key.ext, used, origin, edited))); idx++) used = `${language}-${idx}`;
  return [record.value.original, record.value.edited].flatMap((source, idx) => source === null ? [] : [{ folder: "subs" as const, name: subtitleFileName(key.code, key.ext, used, origin, idx === 1), data: cuesToSrt(parseSubtitles(source)) }]);
}

/** Tells an error of the database from an error in one record. After the first one the work must stop: with a full disk each record would fail and the library would be empty. */
export function watchDatabase(database: Sql) {
  let failed = false;
  const watched = <Result>(work: () => Result) => { try { return work(); } catch (error) { failed = true; throw error; } };
  const sql: Sql = { exec: text => watched(() => database.exec(text)), run: (text, ...values) => watched(() => database.run(text, ...values)), all: (text, ...values) => watched(() => database.all(text, ...values)) };
  return { sql, failed: () => failed };
}

/**
 * Adds the records of a library of schema version 1 to the new tables. The caller owns the transaction and writes the returned files.
 * It can run for more than one library: the same recording is then one row, the later change wins, and lists are joined.
 * A record with no place in the new tables is in `skipped`; nothing is left out silently.
 */
export function convertLibrary(database: Sql, library: Library, options: ConvertOptions = {}): ConvertResult {
  const result: ConvertResult = { media: new Map(), settings: null, files: [], skipped: [], withoutCommentId: 0 };
  const { sql, failed } = watchDatabase(database);
  const records: LibraryRecord[] = [], byId = new Map<string, LibraryRecord>();
  const skip = (record: { id: string; kind: RecordKind }, reason: SkippedRecord["reason"]) => result.skipped.push({ id: record.id, kind: record.kind, reason });
  // The first record of an ID is the current one; the others are unresolved variants of it.
  for (const record of library.records) { if (byId.has(record.id)) { skip(record, "variant"); continue; } byId.set(record.id, record); records.push(record); }
  const attempt = (record: LibraryRecord, work: () => void) => { try { work(); } catch (error) { if (!options.keepGoing || failed()) throw error; skip(record, "failed"); } };
  const homeless = new Set<LibraryRecord>();
  const ofKind = <Kind extends RecordKind>(kind: Kind) => records.filter((record): record is RecordOf<Kind> => record.kind === kind && !homeless.has(record));
  const keys = new Map<string, Key>();
  const wins = (incoming: number, saved: number) => saved === 0 || (options.prefer ? options.prefer === "incoming" : incoming > saved);
  const rowId = () => sql.all<{ id: number }>("SELECT last_insert_rowid() AS id")[0].id;

  const resolveKey = (identity: Identity) => identityKey(sql, identity);
  const isCollection = (source: RecordOf<"source">) => source.value.sourceType === "channel" || source.value.sourceType === "playlist";
  const collectionKind = (source: RecordOf<"source">) => source.value.sourceType === "channel" ? sourceKinds.channel : source.value.sourceType === "playlist" ? sourceKinds.playlist : sourceKinds.page;
  const usedNames = new Set<string>();
  function mediaKey(media: RecordOf<"media">, find: (id: string) => LibraryRecord | undefined): Key {
    const source = media.value.sourceId === null ? undefined : find(media.value.sourceId);
    if (source?.kind === "source") return resolveKey(recordingIdentity(source.value.url));
    const file = media.value.file;
    return { provider: providerId(sql, "file"), code: "file", ext: file ? fileExt(file.name, file.size) : titleExt(media.value.title) };
  }
  const sourceKey = (source: RecordOf<"source">) => resolveKey(collectionIdentity(source.value.url, collectionKind(source)));

  const states = new Map(ofKind("recording-state").map(record => [record.value.mediaId, record]));
  const effects = new Map(ofKind("audio-effects").map(record => [record.value.mediaId, record]));
  const progress = grouped(ofKind("progress"), record => record.value.mediaId);

  for (const media of ofKind("media")) attempt(media, () => {
    const key = mediaKey(media, id => byId.get(id));
    // Two recordings without a file and an address can have one title, but they are not the same recording.
    if (key.code === "file" && !media.value.file) { const base = key.ext; for (let idx = 2; usedNames.has(key.ext); idx++) key.ext = `${base}-${idx}`; usedNames.add(key.ext); }
    const positions = progress.get(media.id) ?? [], own = positions.filter(record => options.progressIds?.has(record.id));
    const position = newest(own.length ? own : positions), state = states.get(media.id), effect = effects.get(media.id);
    const listened = state?.value.listened ?? position?.value.completed ?? false;
    const tapeRate = options.tapeRates?.[media.id];
    const settings: AudioEffectsSettings | undefined = recordingAudioEffects(effect ? [effect] : [], media.id) ?? (tapeRate === undefined ? undefined : { ...defaultAudioEffects, tapeRate });
    const next = {
      title: media.value.title, album: media.value.album ?? null, author: media.value.author ?? null, duration: Math.round(Math.min(position?.value.duration || media.value.duration || 0, maxMediaDuration)),
      flags: (listened ? mediaFlags.completed : 0) | (media.value.mediaType === "video" ? mediaFlags.video : 0) | (state?.value.trashed ? mediaFlags.trashed : 0),
      pos: Math.round(Math.min(position?.value.position ?? 0, maxMediaDuration) * 10), changed: unixSeconds(Math.max(media.updatedAt, position?.updatedAt ?? 0, state?.updatedAt ?? 0, effect?.updatedAt ?? 0)),
    };
    const saved = sql.all<MediaRow>("SELECT id, title, album, author, duration, flags, chain, pos, changed FROM media WHERE provider = ? AND ext = ?", key.provider, key.ext)[0];
    let rows: ReturnType<typeof effectRows> = [];
    if (settings) attempt(effect ?? media, () => { rows = effectRows(settings); });
    let chain = saved?.chain ?? null;
    // A recording that only came from a list does not replace one that the person listened to.
    if (!next.pos && !(next.flags & (mediaFlags.completed | mediaFlags.trashed)) && !next.album && !next.author && !rows.length) next.flags |= mediaFlags.untouched;
    const mine = (next.flags & mediaFlags.untouched) !== 0, theirs = saved !== undefined && (saved.flags & mediaFlags.untouched) !== 0, incomingWins = saved !== undefined && (options.prefer || saved.changed === 0 || mine === theirs ? wins(next.changed, saved.changed) : theirs);
    if (rows.length && (chain === null || incomingWins)) {
      if (chain !== null) sql.run("DELETE FROM effect_chain WHERE id = ? AND name IS NULL", chain);
      sql.run("INSERT INTO effect_chain (name, changed) VALUES (NULL, ?)", unixSeconds(effect?.updatedAt ?? media.updatedAt));
      chain = rowId();
      rows.forEach((row, idx) => sql.run("INSERT INTO effect VALUES (?, ?, ?, ?, ?, ?)", chain, idx + 1, row.type, row.flags, row.params, row.data));
    }
    if (!saved) {
      sql.run("INSERT INTO media (provider, ext, title, album, author, duration, flags, chain, pos, changed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", key.provider, key.ext, next.title, next.album, next.author, next.duration, next.flags, chain, next.pos, next.changed);
      result.media.set(media.id, rowId());
    } else {
      const [chosen, other] = incomingWins ? [next, saved] : [saved, next];
      sql.run("UPDATE media SET title = ?, album = ?, author = ?, duration = ?, flags = ?, chain = ?, pos = ?, changed = ? WHERE id = ?", chosen.title, chosen.album ?? other.album, chosen.author ?? other.author, chosen.duration || other.duration, chosen.flags, chain, chosen.pos, incomingWins && options.prefer ? Math.max(next.changed, saved.changed) : chosen.changed, saved.id);
      result.media.set(media.id, saved.id);
    }
    keys.set(media.id, key);
    // Covers and texts of a video source belong to its recording.
    if (media.value.sourceId !== null && !keys.has(media.value.sourceId)) { keys.set(media.value.sourceId, key); result.media.set(media.value.sourceId, result.media.get(media.id)!); }
  });
  // Without its recording a record has no row to belong to.
  for (const record of records) if ("mediaId" in record.value && !result.media.has(record.value.mediaId)) { homeless.add(record); skip(record, "no-place"); }

  const heats = new Map<number, Uint8Array>();
  for (const record of ofKind("history")) attempt(record, () => { const { value } = record, media = result.media.get(value.mediaId)!; heats.set(media, addHeat(heats.get(media) ?? new Uint8Array(), value.from, value.to)); });
  const sleeps = new Map<number, Uint8Array>();
  for (const [mediaId, places] of Object.entries(options.sleeps ?? {})) { const media = result.media.get(mediaId); if (media !== undefined && places.length) sleeps.set(media, encodeSleeps(places)); }
  for (const media of new Set([...heats.keys(), ...sleeps.keys()])) {
    const heat = heats.get(media) ?? new Uint8Array(), places = sleeps.get(media) ?? new Uint8Array();
    const saved = sql.all<{ heat: Uint8Array; sleeps: Uint8Array }>("SELECT heat, sleeps FROM listening WHERE media = ?", media)[0];
    sql.run("INSERT OR REPLACE INTO listening VALUES (?, ?, ?)", media, saved ? mergeHeat(saved.heat, heat) : heat, saved ? mergeSleeps(saved.sleeps, places) : places);
  }

  const sources = ofKind("source").filter(source => !keys.has(source.id));
  for (const source of sources) if (source.value.sourceType !== "video") attempt(source, () => { keys.set(source.id, sourceKey(source)); }); else skip(source, "no-place");

  const playlists = new Map<string, number>(), taken = new Set<number>();
  for (const playlist of ofKind("playlist")) {
    const owner = playlist.value.sourceId ?? sources.find(source => source.value.feed?.playlistId === playlist.id)?.id, key = owner === undefined ? undefined : keys.get(owner);
    const find = () => key ? sql.all<{ id: number }>("SELECT id FROM playlist WHERE provider = ? AND ext = ?", key.provider, key.ext) : sql.all<{ id: number }>("SELECT id FROM playlist WHERE provider IS NULL AND title = ? ORDER BY id", playlist.value.title);
    let id = find().find(row => !taken.has(row.id))?.id;
    if (id === undefined) {
      const free = key && !find().length;
      sql.run("INSERT INTO playlist (provider, ext, title) VALUES (?, ?, ?)", free ? key.provider : null, free ? key.ext : null, playlist.value.title);
      id = rowId();
    }
    taken.add(id); playlists.set(playlist.id, id);
    const present = sql.all<{ pos: number; media: number }>("SELECT pos, media FROM playlist_item WHERE playlist = ? ORDER BY pos", id), known = new Set(present.map(item => item.media));
    let pos = present.at(-1)?.pos ?? 0;
    for (const mediaId of playlist.value.mediaIds) { const media = result.media.get(mediaId); if (media === undefined) continue; if (!known.has(media)) sql.run("INSERT INTO playlist_item VALUES (?, ?, ?)", id, ++pos, media); known.add(media); }
    if (known.size !== present.length || !present.length) sql.run("UPDATE playlist SET changed = max(changed, ?) WHERE id = ?", unixSeconds(playlist.updatedAt), id);
  }
  for (const source of sources) {
    const key = keys.get(source.id);
    if (!key) continue;
    const feed = source.value.feed, subscription = feed?.subscription, changed = unixSeconds(source.updatedAt);
    const saved = sql.all<{ changed: number }>("SELECT changed FROM source WHERE provider = ? AND ext = ?", key.provider, key.ext)[0];
    if (saved && !wins(changed, saved.changed)) continue;
    const flags = (subscription && subscription.autoDownload !== "off" ? sourceFlags.autoDownload : 0) | (subscription?.autoDownload === "video" ? sourceFlags.video : 0) | (subscription?.enabled ? sourceFlags.subscribed : 0);
    sql.run("INSERT INTO source (provider, ext, kind, title, flags, every, quality, playlist, changed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (provider, ext) DO UPDATE SET kind = excluded.kind, title = excluded.title, flags = excluded.flags, every = excluded.every, quality = excluded.quality, playlist = excluded.playlist, changed = excluded.changed", key.provider, key.ext, collectionKind(source), source.value.title, flags, subscription?.intervalHours ?? 24, subscription?.quality ?? 720, feed ? playlists.get(feed.playlistId) ?? null : null, changed);
  }

  for (const { value } of ofKind("youtube-materials")) sql.run("UPDATE media SET materials = materials | ? WHERE id = ?", languageBit(languageId(sql, value.language)), result.media.get(value.mediaId)!);

  for (const { value, updatedAt } of ofKind("bookmark")) {
    const media = result.media.get(value.mediaId)!, time = wholeSeconds(value.time);
    const saved = sql.all<{ label: string }>("SELECT label FROM bookmark WHERE media = ? AND time = ?", media, time)[0];
    if (!saved) sql.run("INSERT INTO bookmark VALUES (?, ?, ?, ?, ?)", media, time, value.label, unixSeconds(updatedAt), unixSeconds(updatedAt));
    // One second holds one bookmark, so two names in it become one.
    else if (value.label && !saved.label.split(" / ").includes(value.label)) sql.run("UPDATE bookmark SET label = ? WHERE media = ? AND time = ?", saved.label ? `${saved.label} / ${value.label}` : value.label, media, time);
  }
  for (const { value, updatedAt } of ofKind("segment")) {
    const media = result.media.get(value.mediaId)!, start = Math.round(value.start * 10), stop = Math.round(value.end * 10);
    if (sql.all("SELECT added FROM segment WHERE media = ? AND start = ? AND stop = ?", media, start, stop).length) continue;
    let added = unixSeconds(updatedAt);
    while (sql.all("SELECT added FROM segment WHERE media = ? AND added = ?", media, added).length) added++;
    sql.run("INSERT INTO segment (media, start, stop, label, added, changed) VALUES (?, ?, ?, ?, ?, ?)", media, start, stop, value.label, added, unixSeconds(updatedAt));
  }
  for (const note of ofKind("note")) {
    const media = result.media.get(note.value.targetId);
    if (media === undefined) { skip(note, "no-place"); continue; }
    const time = note.value.time ?? note.value.fragment?.start ?? null, whole = time === null ? null : wholeSeconds(time), quote = note.value.fragment?.quote ?? null;
    if (sql.all("SELECT id FROM note WHERE media = ? AND text = ? AND time IS ? AND quote IS ?", media, note.value.text, whole, quote).length) continue;
    let added = unixSeconds(note.updatedAt);
    while (sql.all("SELECT id FROM note WHERE media = ? AND added = ?", media, added).length) added++;
    sql.run("INSERT INTO note (media, time, text, quote, added, changed) VALUES (?, ?, ?, ?, ?, ?)", media, whole, note.value.text, quote, added, unixSeconds(note.updatedAt));
  }
  for (const { value } of ofKind("chapter")) sql.run("INSERT OR IGNORE INTO chapter (media, start, title) VALUES (?, ?, ?)", result.media.get(value.mediaId)!, wholeSeconds(value.start), value.title);

  const texts = ofKind("text"), names = new Set<string>();
  const descriptions = grouped(texts.filter(text => text.value.role === "description"), text => text.value.targetId);
  for (const [targetId, items] of descriptions) {
    const media = result.media.get(targetId);
    if (media === undefined) { items.forEach(item => skip(item, "no-place")); continue; }
    const row = descriptionRow(items), changed = row.edited === null ? 0 : unixSeconds(Math.max(...items.map(item => item.updatedAt))), saved = sql.all<{ changed: number }>("SELECT changed FROM description WHERE media = ?", media)[0];
    if (!saved || wins(changed, saved.changed)) sql.run("INSERT OR REPLACE INTO description VALUES (?, ?, ?, ?)", media, row.original, row.edited, changed);
  }
  for (const record of texts.filter(text => text.value.role === "comment")) {
    const media = result.media.get(record.value.targetId);
    if (media === undefined) { skip(record, "no-place"); continue; }
    const { ext, author, text, unknownLink } = commentRow(record);
    if (unknownLink) result.withoutCommentId++;
    // Two people can write the same words, so equal texts are one comment only when one of them has no ID.
    if (sql.all("SELECT id FROM comment WHERE media = ? AND (ext = ? OR author = ? AND text = ? AND (ext IS NULL OR ? IS NULL))", media, ext, author, text, ext).length) continue;
    sql.run("INSERT INTO comment (media, ext, author, text, posted) VALUES (?, ?, ?, ?, NULL)", media, ext, author, text);
  }
  for (const record of texts.filter(text => text.value.role === "subtitle" || text.value.role === "transcript")) {
    const key = keys.get(record.value.targetId);
    if (!key || !result.media.has(record.value.targetId)) { skip(record, "no-place"); continue; }
    try { for (const file of subtitleFiles(record, key, name => names.has(name))) { names.add(file.name); result.files.push(file); } }
    catch { skip(record, "damaged-text"); }
  }
  for (const record of ofKind("image")) attempt(record, () => {
    const key = keys.get(record.value.targetId);
    if (!key) { skip(record, "no-place"); return; }
    const { type, data } = imageFile(record.value.dataUrl);
    // A recording has one cover file, whatever its type is.
    if (names.has(itemCode(key.code, key.ext))) { skip(record, "same-name"); return; }
    names.add(itemCode(key.code, key.ext)); result.files.push({ folder: "covers", name: coverFileName(itemCode(key.code, key.ext), type), data });
  });

  const before = new Map((options.previous?.records ?? []).map(record => [record.id, record]));
  const find = (id: string) => before.get(id) ?? byId.get(id);
  // A record that was added again after its removal is not deleted.
  const present = new Set(records.map(record => canonical(deletedKey(record))));
  for (const mark of library.tombstones ?? []) {
    const record = before.get(mark.id);
    if (byId.has(mark.id)) continue;
    const key = record && deletedKey(record);
    if (!key) { skip(mark, "no-key"); continue; }
    if (present.has(canonical(key))) continue;
    sql.run("INSERT INTO deleted VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET at = max(at, excluded.at)", key.provider, key.ext, key.what, unixSeconds(mark.deletedAt));
  }
  /** The key of a removed record, from the copy of the library before the removal. Notes and bookmarks add their time to the ext of the recording. */
  function deletedKey(record: LibraryRecord): { provider: number | null; ext: string; what: number } | null {
    if (record.kind === "media") { const { provider, ext } = mediaKey(record, find); return { provider, ext, what: deletedKinds.media }; }
    if (record.kind === "source") { if (!isCollection(record)) return null; const { provider, ext } = sourceKey(record); return { provider, ext, what: deletedKinds.source }; }
    if (record.kind === "playlist") { const source = record.value.sourceId === undefined ? undefined : find(record.value.sourceId); return source?.kind === "source" ? { ...pick(sourceKey(source)), what: deletedKinds.playlist } : { provider: null, ext: record.value.title, what: deletedKinds.playlist }; }
    if (record.kind !== "note" && record.kind !== "bookmark" && record.kind !== "segment") return null;
    const media = find(record.kind === "note" ? record.value.targetId : record.value.mediaId);
    if (media?.kind !== "media") return null;
    const { provider, ext } = mediaKey(media, find);
    return { provider, ext: `${ext}@${record.kind === "bookmark" ? wholeSeconds(record.value.time) : unixSeconds(record.updatedAt)}`, what: deletedKinds[record.kind] };
  }
  function pick({ provider, ext }: Key) { return { provider, ext }; }

  // Notes of the earlier form become the one note of their recording (memo.ts).
  foldLegacyNotes(sql);
  result.settings = ofKind("settings")[0]?.value ?? null;
  return result;
}
