import { browserDownloadUrl } from "./download-choice";
import type { RecordingTransfer } from "./recording-transfer";
import type { PlaylistRow, libraryPlaylistIndex } from "./library-playlists";

export type DownloadPlaylist = PlaylistRow["playlist"];
/** What the banner and the playlist cards show about the download queue. remaining counts the unfinished downloads, with the current one. */
export type DownloadProgress = { state: "adding" | "downloading" | "queued" | "waiting"; title: string; remaining: number; percent?: number };
export type DownloadWork = "active" | "queued" | "paused" | "stopped" | "ready";
export type DownloadGroup<Row> = { kind: "download-group"; key: string; playlist: DownloadPlaylist; rows: Row[] };
/** One member of a download group: percent is the known progress of this download. */
export type DownloadMember = { work: DownloadWork; percent?: number };

/** The names of the desktop list, the Android list and the transfer queue mean the same five kinds of work. */
export function downloadWork(status: string): DownloadWork {
  if (["downloading", "running", "finishing", "cancelling"].includes(status)) return "active";
  if (status === "queued" || status === "waiting") return "queued";
  return status === "paused" || status === "ready" ? status : "stopped";
}

/** Library recording of each downloadable address. */
export function mediaByAddress(cards: ReadonlyMap<string, { sourceUrl?: string }>) {
  const media = new Map<string, string>();
  for (const [mediaId, card] of cards) {
    const url = card.sourceUrl && (browserDownloadUrl(card.sourceUrl) ?? card.sourceUrl);
    if (url && !media.has(url)) media.set(url, mediaId);
  }
  return (url: string) => media.get(browserDownloadUrl(url) ?? url);
}

/** Two or more downloads of one playlist become one group at the place of its first row. A recording of several playlists goes to the one with the most rows, so it is never shown twice. */
export function groupDownloadRows<Row>(rows: readonly Row[], memberships: ReturnType<typeof libraryPlaylistIndex>["memberships"] | undefined, mediaIdFor: (row: Row) => string | undefined): (Row | DownloadGroup<Row>)[] {
  if (!memberships) return [...rows];
  const playlistsFor = (row: Row) => { const mediaId = mediaIdFor(row); return mediaId ? memberships.get(mediaId) ?? [] : []; };
  const counts = new Map<string, number>();
  for (const row of rows) for (const playlist of playlistsFor(row)) counts.set(playlist.id, (counts.get(playlist.id) ?? 0) + 1);
  const chosen = new Map<Row, DownloadPlaylist>(), sizes = new Map<string, number>();
  for (const row of rows) {
    const playlist = playlistsFor(row).reduce<DownloadPlaylist | undefined>((best, item) => !best || counts.get(item.id)! > counts.get(best.id)! ? item : best, undefined);
    if (playlist) { chosen.set(row, playlist); sizes.set(playlist.id, (sizes.get(playlist.id) ?? 0) + 1); }
  }
  const groups = new Map<string, DownloadGroup<Row>>(), result: (Row | DownloadGroup<Row>)[] = [];
  for (const row of rows) {
    const playlist = chosen.get(row);
    if (!playlist || sizes.get(playlist.id)! < 2) { result.push(row); continue; }
    const group = groups.get(playlist.id);
    if (group) { group.rows.push(row); continue; }
    const next: DownloadGroup<Row> = { kind: "download-group", key: `playlist:${playlist.id}`, playlist, rows: [row] };
    groups.set(playlist.id, next); result.push(next);
  }
  return result;
}
export const isDownloadGroup = <Row>(row: Row | DownloadGroup<Row>): row is DownloadGroup<Row> => typeof row === "object" && row !== null && (row as { kind?: unknown }).kind === "download-group";

export function downloadGroupFacts(members: readonly DownloadMember[]) {
  const count = (work: DownloadWork) => members.filter(member => member.work === work).length;
  const facts = { total: members.length, ready: count("ready"), active: count("active"), queued: count("queued"), paused: count("paused"), stopped: count("stopped") };
  const done = members.reduce((sum, member) => sum + (member.work === "ready" ? 100 : member.work === "active" ? Math.max(0, Math.min(100, member.percent ?? 0)) : 0), 0);
  return { ...facts, percent: facts.total ? Math.floor(done / facts.total) : 0 };
}

/** Download state of a whole playlist for its card: running or waiting work with the share of saved recordings, or nothing. */
export function collectionTransfer(mediaIds: readonly string[], cards: ReadonlyMap<string, { sourceUrl?: string }>, transferOf: ((url: string) => RecordingTransfer | undefined) | undefined): RecordingTransfer | undefined {
  if (!transferOf) return undefined;
  const states = mediaIds.flatMap(mediaId => { const source = cards.get(mediaId)?.sourceUrl, found = source && transferOf(browserDownloadUrl(source) ?? source); return found ? [found] : []; });
  const running = states.some(item => item.state === "downloading");
  if (!running && !states.some(item => item.state === "queued")) return undefined;
  const done = states.reduce((sum, item) => sum + (item.state === "saved" ? 100 : item.state === "downloading" ? item.percent ?? 0 : 0), 0);
  return { state: running ? "downloading" : "queued", percent: Math.floor(done / states.length) };
}