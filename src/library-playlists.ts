import type { Library } from "./data/model";
import { primaryRecords } from "./library";
import { trashedRecordingIds } from "./recording-trash";

type PlayedTrack = { mediaId: string; title: string; playedAt: number };
type PlaylistSummary = { id: string; title: string; mediaIds: string[]; last?: PlayedTrack; updatedAt: number };

export function libraryPlaylistIndex(library: Library) {
  const records = primaryRecords(library);
  const trashed = trashedRecordingIds(library);
  const titles = new Map(records.flatMap(record => record.kind === "media" && !trashed.has(record.id) ? [[record.id, record.value.title] as const] : []));
  const played = new Map<string, number>();
  const memberships = new Map<string, PlaylistSummary[]>();

  for (const record of records) {
    if (record.kind !== "history" && record.kind !== "progress") continue;
    const time = record.kind === "history" ? record.value.endedAt : record.value.position > 0 || record.value.completed ? record.updatedAt : 0;
    const { mediaId } = record.value;
    if (titles.has(mediaId) && time > (played.get(mediaId) ?? 0)) played.set(mediaId, time);
  }
  for (const record of records) {
    if (record.kind !== "playlist") continue;
    const mediaIds = [...new Set(record.value.mediaIds.filter(mediaId => titles.has(mediaId)))];
    let last: PlayedTrack | undefined;
    for (const mediaId of mediaIds) {
      const playedAt = played.get(mediaId);
      if (playedAt !== undefined && (!last || playedAt > last.playedAt)) last = { mediaId, title: titles.get(mediaId)!, playedAt };
    }
    const summary: PlaylistSummary = { id: record.id, title: record.value.title, mediaIds, last, updatedAt: record.updatedAt };
    for (const mediaId of mediaIds) {
      const playlists = memberships.get(mediaId);
      if (playlists) playlists.push(summary);
      else memberships.set(mediaId, [summary]);
    }
  }
  return { memberships, played };
}

type PlaylistRowFacts = { updatedAt?: number; playedAt?: number; listenedSeconds?: number; materialCount?: number };
/** One card for a playlist; members keeps the grouped rows in the playlist order so the card can show them again. */
export type PlaylistRow<Member = unknown> = Required<PlaylistRowFacts> & { kind: "playlist"; key: string; title: string; playlist: PlaylistSummary; members: Member[] };

export function groupPlaylistRows<Row extends PlaylistRowFacts>(rows: Row[], memberships: ReadonlyMap<string, PlaylistSummary[]>, mediaIdFor: (row: Row) => string | undefined) {
  const grouped = new Map<string, PlaylistRow<Row>>();
  const result: (Row | PlaylistRow<Row>)[] = [];
  for (const entry of rows) {
    const mediaId = mediaIdFor(entry);
    const playlists = mediaId ? memberships.get(mediaId) : undefined;
    if (!playlists) { result.push(entry); continue; }
    for (const playlist of playlists) {
      let row = grouped.get(playlist.id);
      if (!row) {
        row = { kind: "playlist", key: `playlist:${playlist.id}`, title: playlist.title, playlist, updatedAt: playlist.updatedAt,
          playedAt: playlist.last?.playedAt ?? 0, listenedSeconds: 0, materialCount: 0, members: [] };
        grouped.set(playlist.id, row);
        result.push(row);
      }
      row.members.push(entry);
      row.playedAt = Math.max(row.playedAt, entry.playedAt ?? 0);
      row.updatedAt = Math.max(row.updatedAt, entry.updatedAt ?? 0);
      row.listenedSeconds += entry.listenedSeconds ?? 0;
      row.materialCount += entry.materialCount ?? 0;
    }
  }
  // Members follow the playlist order, not the order of the list they came from.
  for (const row of grouped.values()) {
    const order = new Map(row.playlist.mediaIds.map((mediaId, idx) => [mediaId, idx]));
    row.members.sort((first, second) => (order.get(mediaIdFor(first) ?? "") ?? Infinity) - (order.get(mediaIdFor(second) ?? "") ?? Infinity));
  }
  return result;
}
