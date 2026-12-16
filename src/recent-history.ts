import type { resumeHistory } from "./library";
import { sortLibraryItems, type LibrarySort } from "./library-sort";
import { groupPlaylistRows, type libraryPlaylistIndex } from "./library-playlists";
import type { MediaItem } from "./playback";
import type { BrowserMediaVisit } from "./sources";

export type HistoryFilter = "all" | "player" | "browser";
export type RecentFile = { item: MediaItem; title: string; mediaId?: string; target: "select" | "recent" };
type Group = ReturnType<typeof resumeHistory>[number];
type RecentRow = { key: string; title: string; playedAt: number; listenedSeconds?: number } & (
  { kind: "group"; group: Group } | { kind: "file"; file: RecentFile } | { kind: "browser"; visit: BrowserMediaVisit }
);

/** A browser page title without the site name that the website adds at the end, for example "Chapter 1 - YouTube". */
export function visitTitle(title: string) {
  return title.replace(/\s+[-–|]\s+YouTube\s*$/i, "").trim();
}

/** History day groups: rows keep their order, and a new group starts when the local calendar day of playedAt changes. Rows without a time join the last group. */
export function historyDays<Row extends { playedAt: number }>(rows: Row[]) {
  const days: { day: number; rows: Row[] }[] = [];
  for (const row of rows) {
    const day = row.playedAt ? new Date(row.playedAt).setHours(0, 0, 0, 0) : days.at(-1)?.day ?? 0;
    if (days.at(-1)?.day === day) days.at(-1)!.rows.push(row);
    else days.push({ day, rows: [row] });
  }
  return days;
}

export function recentHistoryRows(
  groups: Group[], files: RecentFile[], visits: BrowserMediaVisit[], currentId: string | null, positionUpdated: number,
  filter: HistoryFilter, query: string, sort: LibrarySort, russian: boolean, playlists?: ReturnType<typeof libraryPlaylistIndex>,
  /** The library recording of a browser address, so a browser visit joins the playlist card of that recording. */
  visitMediaId?: (url: string) => string | undefined
) {
  const rows: RecentRow[] = [];
  if (filter !== "browser") {
    const represented = new Set<string>();
    for (const group of groups) {
      const key = `media:${group.mediaId}`;
      represented.add(key);
      rows.push({ kind: "group", group, key, title: group.title, listenedSeconds: group.listenedSeconds,
        playedAt: Math.max(group.sessions[0]?.endedAt ?? 0, group.mediaId === currentId ? positionUpdated : 0, playlists?.played.get(group.mediaId) ?? 0) });
    }
    for (const file of files) {
      const key = file.mediaId ? `media:${file.mediaId}` : `file:${file.item.id}`;
      if (represented.has(key)) continue;
      represented.add(key);
      rows.push({ kind: "file", file, key, title: file.title, playedAt: file.mediaId ? playlists?.played.get(file.mediaId) ?? 0 : 0 });
    }
  }
  if (filter !== "player") {
    for (const visit of visits) rows.push({ kind: "browser", visit, key: `browser:${visit.kind}:${visit.url}`, title: visitTitle(visit.title) || visit.url, playedAt: visit.playedAt });
  }
  const terms = query.toLocaleLowerCase().trim().split(/\s+/);
  const matching = rows.filter(row => {
    const searchable = (row.kind === "browser" ? `${row.title} ${row.visit.url}` : row.title).toLocaleLowerCase();
    return terms.every(term => searchable.includes(term));
  });
  const grouped = playlists && !query.trim() ? groupPlaylistRows(matching, playlists.memberships,
    row => row.kind === "group" ? row.group.mediaId : row.kind === "file" ? row.file.mediaId : visitMediaId?.(row.visit.url)) : matching;
  for (const row of grouped) if (row.kind === "playlist") row.members.sort((first, second) => second.playedAt - first.playedAt);
  grouped.sort((first, second) => second.playedAt - first.playedAt);
  return sortLibraryItems(grouped, sort, row => row.title, russian, row => ({ played: row.playedAt || undefined, listened: row.listenedSeconds }));
}
