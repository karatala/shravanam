import { audioEffectsFilters, hasAudioEffects, recordingAudioEffects, type AudioEffectsSettings } from "./audio-effects";
import type { Library, LibraryRecord } from "./data/model";
import { primaryRecords } from "./library";
import { formatTime, tapeCorrection, type ClipFade } from "./playback";
import { textCues } from "./selected-export";
import type { SubtitleCue } from "./timed-text";

/**
 * A clip: a part of a recording saved as its own audio file, with the sound effects of the recording and with what the library knows about this part (owner request of 2026-12-30).
 * This module owns the request, the limits, the times and the text that goes into the file. A host only finds the local audio, runs ffmpeg and writes the file that the person chose.
 */
export type ClipFormat = "m4a" | "mp3" | "opus";
/** about: author, album and cover; source: the title, web address and times of the recording; textId: the subtitle track whose lines go into the file, or null. */
export type ClipParts = { about: boolean; source: boolean; description: boolean; chapters: boolean; textId: string | null };
export type ClipRequest = { mediaId: string; start: number; end: number; title: string; format: ClipFormat; effects: boolean; /** Seconds of the recording with a smooth start and end; 0 is none. */ fadeIn: number; fadeOut: number; parts: ClipParts };
export type ClipCommand = { type: "state" | "cancel" } | { type: "start"; clip: ClipRequest } | { type: "waveform"; mediaId: string; start: number; end: number };
export type ClipJob = { id: number; mediaId: string; phase: "downloading" | "choosing" | "saving" | "complete" | "cancelled" | "failed"; percent: number | null; error: string; name: string };
export type ClipState = { job: ClipJob | null };
/** local: the audio of the recording is on this device. peaks: the loudness 0..1 of equal parts of the asked time, empty when it cannot be read. */
export type ClipWaveform = { local: boolean; peaks: number[] };

export const clipLimits = { minSeconds: 0.5, maxSeconds: 6 * 60 * 60, titleLength: 300, fadeSeconds: 10, edgeSeconds: 4, waveformSeconds: 30 * 60, waveformRate: 4000, peaks: 240, timeoutMs: 30 * 60 * 1000 };
/** The encoder options of ffmpeg for each kind of file. Android checks and uses the same options. */
export const clipFormats: Record<ClipFormat, { label: string; mime: string; encoder: string[] }> = {
  m4a: { label: "M4A", mime: "audio/mp4", encoder: ["-c:a", "aac", "-b:a", "160k", "-f", "ipod"] },
  mp3: { label: "MP3", mime: "audio/mpeg", encoder: ["-c:a", "libmp3lame", "-q:a", "2", "-id3v2_version", "3", "-f", "mp3"] },
  opus: { label: "Opus", mime: "audio/ogg", encoder: ["-c:a", "libopus", "-b:a", "96k", "-f", "opus"] },
};
export const clipErrors = {
  file: "The audio of this recording is not on this device. Download the recording or open its file, then save the clip. / Звука этой записи нет на устройстве. Скачайте запись или откройте её файл, затем сохраните клип.",
  download: "The audio of this recording did not download. Check the connection and Downloads, then press Retry. / Звук этой записи не скачался. Проверьте соединение и «Загрузки», затем нажмите «Повторить».",
  busy: "Another clip is being saved. Wait for it or cancel it. / Другой клип ещё сохраняется. Дождитесь его или отмените.",
  encode: "Cannot make the clip from this file. Check that the recording plays and that there is free space, then retry. / Не удалось сделать клип из этого файла. Проверьте, что запись воспроизводится и есть свободное место, затем повторите.",
  range: "Choose a part from 0.5 seconds to 6 hours inside the recording, for example 01:30 - 02:10. / Выберите отрезок от 0,5 секунды до 6 часов внутри записи, например 01:30 - 02:10.",
} as const;

const recordId = (value: unknown) => typeof value === "string" && /^[a-z][a-z0-9_-]{0,95}$/.test(value);
const fields = (value: unknown, names: string) => !!value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).sort().join(" ") === names;
const seconds = (start: unknown, end: unknown, min: number, max: number) => typeof start === "number" && typeof end === "number" && Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end - start >= min - 0.001 && end - start <= max + 0.001;
export function validClipCommand(input: unknown): input is ClipCommand {
  if (!input || typeof input !== "object") return false;
  const command = input as ClipCommand;
  if (command.type === "state" || command.type === "cancel") return fields(command, "type");
  if (command.type === "waveform") return fields(command, "end mediaId start type") && recordId(command.mediaId) && seconds(command.start, command.end, clipLimits.minSeconds, clipLimits.waveformSeconds);
  if (command.type !== "start" || !fields(command, "clip type") || !fields(command.clip, "effects end fadeIn fadeOut format mediaId parts start title")) return false;
  const clip = command.clip, parts = clip.parts;
  return recordId(clip.mediaId) && seconds(clip.start, clip.end, clipLimits.minSeconds, clipLimits.maxSeconds) && typeof clip.title === "string" && clip.title.length <= clipLimits.titleLength && Object.hasOwn(clipFormats, clip.format) && typeof clip.effects === "boolean"
    && [clip.fadeIn, clip.fadeOut].every(value => Number.isFinite(value) && value >= 0 && value <= clipLimits.fadeSeconds) && clip.fadeIn + clip.fadeOut <= clip.end - clip.start + 0.001
    && fields(parts, "about chapters description source textId") && [parts.about, parts.chapters, parts.description, parts.source].every(value => typeof value === "boolean") && (parts.textId === null || recordId(parts.textId));
}

/** A part of the recording that the clip can start from: the active A-B loop, 30 seconds from the current place, a saved A-B segment or a chapter. */
export type ClipRange = { id: string; kind: "loop" | "here" | "segment" | "chapter"; start: number; end: number; label: string };
export function clipRanges(records: readonly LibraryRecord[], mediaId: string, time: number, duration: number, loop?: { start: number; end?: number } | null): ClipRange[] {
  const limit = duration > 0 ? duration : Infinity;
  const hereEnd = Math.min(limit, time + 30), here: ClipRange = { id: "here", kind: "here", start: Math.max(0, Math.min(time, hereEnd - 30)), end: hereEnd, label: "" };
  const segments = records.flatMap(record => record.kind === "segment" && record.value.mediaId === mediaId ? [{ id: record.id, kind: "segment" as const, start: record.value.start, end: record.value.end, label: record.value.label }] : []);
  const chapters = records.flatMap(record => record.kind === "chapter" && record.value.mediaId === mediaId ? [{ id: record.id, kind: "chapter" as const, start: record.value.start, end: record.value.end, label: record.value.title }] : []).sort((left, right) => left.start - right.start);
  // A chapter ends at its end or where the next chapter starts, as in the marker list.
  const closed = chapters.map((chapter, idx) => ({ ...chapter, end: Math.min(chapter.end, chapters[idx + 1]?.start ?? Infinity) }));
  return [...(loop?.end !== undefined ? [{ id: "loop", kind: "loop" as const, start: loop.start, end: loop.end, label: "" }] : []), here, ...segments.sort((left, right) => left.start - right.start), ...closed]
    .map(range => ({ ...range, end: Math.min(range.end, limit) })).filter(range => range.end - range.start >= clipLimits.minSeconds);
}

/** The part of the timeline that the window shows around a clip: some seconds on both sides, so the handles can move outwards. */
export function clipView(start: number, end: number, duration: number) {
  const margin = Math.max(5, (end - start) * 0.25);
  return { start: Math.max(0, start - margin), end: Math.min(duration > 0 ? duration : Infinity, end + margin) };
}

/** Some seconds around one border, for its exact place. */
export function clipEdgeView(edge: number, duration: number) {
  return { start: Math.max(0, edge - clipLimits.edgeSeconds), end: Math.min(duration > 0 ? duration : Infinity, edge + clipLimits.edgeSeconds) };
}

/** The loudness of equal parts of mono PCM that comes in blocks. */
export function createPeaks(samples: number, count = clipLimits.peaks) {
  const peaks = new Array<number>(count).fill(0);
  let position = 0;
  return { add(value: number) { const idx = Math.floor(position++ * count / samples); if (idx < count) peaks[idx] = Math.max(peaks[idx], Math.abs(value)); }, peaks };
}

/** The recording has effects or a tape correction that a clip can take. */
export const clipHasEffects = (settings: AudioEffectsSettings | undefined) => !!settings && (hasAudioEffects(settings) || settings.tapeRate !== tapeCorrection.neutral);
/** The ffmpeg filters of the recording effects, in the order of the player: the effects, then the tape correction, which changes the speed and the pitch together. */
export function clipFilter(settings: AudioEffectsSettings | undefined) {
  if (!settings) return "";
  const tape = settings.tapeRate === tapeCorrection.neutral ? "" : `aresample=48000,asetrate=${480 * settings.tapeRate},aresample=48000`;
  return [audioEffectsFilters(settings), tape].filter(Boolean).join(",");
}

/** The smooth start and end as the last filters. All times are seconds of the file. */
export function clipFades(fadeIn: number, fadeOut: number, length: number) {
  return [fadeIn > 0 ? `afade=t=in:st=0:d=${fadeIn.toFixed(3)}` : "", fadeOut > 0 ? `afade=t=out:st=${(length - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}` : ""].filter(Boolean).join(",");
}

/** The loudness 0..1 at a time of the recording while the person listens to a clip. Android has the same rule in PlaybackLoops.fadeGain. */
export function clipFadeGain(fade: ClipFade, time: number) {
  if (time < fade.start || time > fade.end) return 1;
  return Math.min(1, fade.fadeIn ? (time - fade.start) / fade.fadeIn : 1) * Math.min(1, fade.fadeOut ? (fade.end - time) / fade.fadeOut : 1);
}
/** The same rule as an mpv filter: it works on the time of the recording, so a seek needs no new filter and the user volume stays. */
export function mpvClipFadeFilter(fade: ClipFade) {
  const slopes = [fade.fadeIn ? `min(1,(t-${fade.start.toFixed(3)})/${fade.fadeIn.toFixed(3)})` : "", fade.fadeOut ? `min(1,(${fade.end.toFixed(3)}-t)/${fade.fadeOut.toFixed(3)})` : ""].filter(Boolean);
  return `@shravanam-clip-fade:lavfi=[asetnsamples=n=256:p=0,volume=eval=frame:volume='if(between(t,${fade.start.toFixed(3)},${fade.end.toFixed(3)}),${slopes.join("*") || "1"},1)']`;
}

/** Cues inside the clip with times from the start of the file. scale: the length of the file for one second of the recording. */
export function clipCues(cues: readonly SubtitleCue[], start: number, end: number, scale = 1): SubtitleCue[] {
  const inside: SubtitleCue[] = [];
  for (const cue of cues) {
    const text = cue.text.replace(/\s+/g, " ").trim();
    if (!text || cue.end <= start || cue.start >= end || inside.at(-1)?.text === text) continue;
    inside.push({ start: (Math.max(cue.start, start) - start) * scale, end: (Math.min(cue.end, end) - start) * scale, text });
  }
  return inside;
}
/** Song text with times, "[01:05.20]Text": players with a text view follow it, and other players show it as usual text. */
export function clipLyrics(cues: readonly SubtitleCue[]) {
  return cues.map(cue => { const hundredths = Math.floor(cue.start * 100 + 0.001); return `[${String(Math.floor(hundredths / 6000)).padStart(2, "0")}:${String(Math.floor(hundredths / 100) % 60).padStart(2, "0")}.${String(hundredths % 100).padStart(2, "0")}]${cue.text}`; }).join("\n");
}

/** A file name that Windows, macOS, Linux and Android accept. */
export function clipFileName(title: string, format: ClipFormat) {
  const name = title.replace(/(\d):(?=\d)/g, "$1.").replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120).replace(/^[. ]+|[. ]+$/g, "");
  return `${name && !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name) ? name : `clip ${name}`.trim()}.${format}`;
}

const metadataValue = (value: string) => value.replace(/\r\n?/g, "\n").replace(/\u0000/g, "").replace(/[=;#\\\n]/g, "\\$&");
const bytesOf = (base64: string) => Uint8Array.from(atob(base64), char => char.charCodeAt(0));
/** The cover of an Opus file is a FLAC picture block in a text field; ffmpeg cannot put a picture stream there. */
function pictureBlock(mime: string, base64: string) {
  const image = bytesOf(base64), type = new TextEncoder().encode(mime), block = new Uint8Array(32 + type.length + image.length), view = new DataView(block.buffer);
  view.setUint32(0, 3); view.setUint32(4, type.length); block.set(type, 8); view.setUint32(28 + type.length, image.length); block.set(image, 32 + type.length);
  let text = "";
  for (let offset = 0; offset < block.length; offset += 8192) text += String.fromCharCode(...block.subarray(offset, offset + 8192));
  return btoa(text);
}

/** outputSeconds is the length of the file. metadata is an ffmetadata text for ffmpeg. cover is a separate picture for formats that take a picture stream. */
export type PreparedClip = { start: number; seconds: number; outputSeconds: number; filter: string; metadata: string; cover: { mime: string; base64: string } | null; filename: string; mime: string; encoder: string[] };
export function prepareClip(library: Library, clip: ClipRequest): PreparedClip {
  const records = primaryRecords(library), { mediaId, start, end, format, parts } = clip;
  const media = records.find(record => record.id === mediaId && record.kind === "media");
  if (media?.kind !== "media") throw new Error("This recording is no longer in the library. Open another recording. / Этой записи больше нет в библиотеке. Откройте другую запись.");
  if (!seconds(start, end, clipLimits.minSeconds, clipLimits.maxSeconds)) throw new Error(clipErrors.range);
  const source = records.find(record => record.kind === "source" && record.id === media.value.sourceId), own = (targetId: string) => targetId === mediaId || targetId === media.value.sourceId;
  const settings = clip.effects ? recordingAudioEffects(records, mediaId) : undefined;
  const scale = tapeCorrection.neutral / (settings?.tapeRate ?? tapeCorrection.neutral), outputSeconds = (end - start) * scale;
  const title = clip.title.trim() || media.value.title;
  const tags: [string, string | undefined][] = [["title", title]];
  let cover: PreparedClip["cover"] = null;
  if (parts.about) {
    tags.push(["artist", media.value.author], ["album", media.value.album]);
    const image = records.find(record => record.kind === "image" && record.value.role === "cover" && own(record.value.targetId));
    const data = image?.kind === "image" ? /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(image.value.dataUrl) : null;
    if (data) { if (format === "opus") tags.push(["METADATA_BLOCK_PICTURE", pictureBlock(data[1], data[2])]); else cover = { mime: data[1], base64: data[2] }; }
  }
  if (parts.source) {
    let address = source?.kind === "source" ? source.value.url : "";
    if (address) { const link = new URL(address); if (["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(link.hostname)) { link.searchParams.set("t", String(Math.floor(start))); address = link.href; } }
    tags.push(["comment", [address, media.value.title === title ? "" : media.value.title, `${formatTime(start)} - ${formatTime(end)}`].filter(Boolean).join("\n")]);
  }
  if (parts.description) {
    const description = records.find(record => record.kind === "text" && record.value.role === "description" && own(record.value.targetId));
    if (description?.kind === "text") tags.push(["description", description.value.edited ?? description.value.original]);
  }
  if (parts.textId) {
    const track = records.find(record => record.id === parts.textId && record.kind === "text" && own(record.value.targetId));
    if (track?.kind === "text") tags.push(["lyrics", clipLyrics(clipCues(textCues(track), start, end, scale))]);
  }
  const chapters = parts.chapters ? clipRanges(records, mediaId, 0, 0).filter(range => range.kind === "chapter" && range.end > start && range.start < end) : [];
  const time = (value: number) => Math.round((Math.min(Math.max(value, start), end) - start) * scale * 1000);
  const lines = [";FFMETADATA1", ...tags.flatMap(([name, value]) => value?.trim() ? [`${name}=${metadataValue(value.trim())}`] : []), ...chapters.flatMap(chapter => ["[CHAPTER]", "TIMEBASE=1/1000", `START=${time(chapter.start)}`, `END=${time(chapter.end)}`, `title=${metadataValue(chapter.label)}`])];
  return { start, seconds: end - start, outputSeconds, filter: [clipFilter(settings), clipFades(clip.fadeIn * scale, clip.fadeOut * scale, outputSeconds)].filter(Boolean).join(","), metadata: lines.join("\n") + "\n", cover, filename: clipFileName(title, format), mime: clipFormats[format].mime, encoder: clipFormats[format].encoder };
}

/** The ffmpeg arguments of the desktop: the cut is made while reading, so the length is that of the recording, before a tape correction. */
export function clipArguments(clip: PreparedClip, files: { source: string; metadata: string; cover: string | null; output: string }) {
  return ["-nostdin", "-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1", "-protocol_whitelist", "file,pipe", "-ss", clip.start.toFixed(3), "-t", clip.seconds.toFixed(3), "-i", files.source, "-f", "ffmetadata", "-i", files.metadata, ...(files.cover ? ["-i", files.cover] : []),
    "-map", "0:a:0", ...(files.cover ? ["-map", "2:v:0", "-c:v", "copy", "-disposition:v:0", "attached_pic"] : []), "-map_metadata", "1", "-map_chapters", "1", ...(clip.filter ? ["-af", clip.filter] : []), ...clip.encoder, "-y", files.output];
}
/** The done share of the -progress output of ffmpeg, or null when the text has no time yet. */
export function clipProgress(output: string, outputSeconds: number) {
  const times = [...output.matchAll(/out_time_us=(\d+)/g)];
  return times.length ? Math.max(0, Math.min(99, Math.floor(Number(times.at(-1)![1]) / 10000 / outputSeconds))) : null;
}
