import type { Library } from "./data/model";
import { parseSubtitles, type SubtitleCue } from "./timed-text";
import { validSubtitleLanguage } from "./youtube-library";

export type VideoCaptionTrack = { id: string; language: string; role: "subtitle" | "transcript"; cues: SubtitleCue[] };
export function videoCaptionLanguages(value: unknown): string[] { if (!Array.isArray(value) || value.length > 6 || value.some(language => !validSubtitleLanguage(language))) throw new Error("Invalid subtitle languages"); return [...new Set(value.map(language => language.toLowerCase()))]; }
/** Edited timed text is authoritative. An invalid edit must not silently display the old words. */
export function videoCaptionTracks(library: Library, mediaId: string): VideoCaptionTrack[] {
  const media = library.records.find(record => record.id === mediaId && record.kind === "media"); if (media?.kind !== "media") return [];
  const tracks: VideoCaptionTrack[] = [];
  for (const record of library.records) {
    if (record.kind !== "text" || ![media.id, media.value.sourceId].includes(record.value.targetId) || record.value.role !== "subtitle" && record.value.role !== "transcript") continue;
    const text = record.value; let cues: SubtitleCue[];
    if (text.edited !== null) { try { cues = parseSubtitles(text.edited); } catch { continue; } }
    else if (text.cues.length) cues = text.cues;
    else { try { cues = parseSubtitles(text.original); } catch { continue; } }
    if (cues.length > 100000 || !cues.length || cues.some(cue => !Number.isFinite(cue.start) || !Number.isFinite(cue.end) || cue.start < 0 || cue.end < cue.start || typeof cue.text !== "string" || cue.text.length > 100000)) continue;
    tracks.push({ id: record.id, language: text.language, role: text.role === "transcript" ? "transcript" : "subtitle", cues: cues.map(cue => ({ start: cue.start, end: cue.end, text: cue.text.replace(/<[^>]*>/g, "") })).sort((a, b) => a.start - b.start) });
    if (tracks.length >= 128) break;
  }
  return tracks;
}
export function selectVideoCaptionTrack(tracks: readonly VideoCaptionTrack[], selected: string | null, languages: readonly string[]): VideoCaptionTrack | null {
  if (selected === "off") return null;
  const exact = selected && tracks.find(track => track.id === selected); if (exact) return exact;
  for (const language of languages.slice(0, 8)) { const match = tracks.find(track => track.language.toLowerCase() === language.toLowerCase()) ?? tracks.find(track => track.language.split("-")[0].toLowerCase() === language.split("-")[0].toLowerCase()); if (match) return match; }
  return tracks[0] ?? null;
}
export type CaptionIndex = { cues: SubtitleCue[]; maxEnds: number[] };
export function indexVideoCaptions(cues: SubtitleCue[]): CaptionIndex { let end = 0; return { cues, maxEnds: cues.map(cue => end = Math.max(end, cue.end)) }; }
/** End-exclusive timing clears gaps and handles seeks in either direction and overlapping cues. */
export function videoCaptionAt(index: CaptionIndex, seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  let low = 0, high = index.cues.length;
  while (low < high) { const middle = (low + high) >>> 1; if (index.cues[middle].start <= seconds) low = middle + 1; else high = middle; }
  const lines: string[] = [];
  for (let at = low - 1, scanned = 0; at >= 0 && index.maxEnds[at] > seconds && scanned++ < 4096; at--) { const cue = index.cues[at]; if (cue.end > seconds && cue.text.trim() && !lines.includes(cue.text)) lines.unshift(cue.text); if (lines.join("\n").length > 16000 || lines.length >= 16) break; }
  return lines.join("\n").slice(0, 16000);
}
