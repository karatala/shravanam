import { emptyTally, mergeSnapshot, type JoinTally } from "./exchange";
import { mediaFlags, type Sql } from "./schema";

/** Rows of the library that the person knows, for the numbers before and after a join. A recording that only a download of this device uses is not counted. */
export type TableCounts = { recordings: number; positions: number; bookmarks: number; notes: number; chapters: number; playlists: number; sources: number; listened: number };
export type JoinCounts = { before: TableCounts; after: TableCounts; tally: JoinTally };

export function tableCounts(sql: Sql): TableCounts {
  const count = (query: string, ...values: number[]) => sql.all<{ count: number }>(query, ...values)[0].count;
  const recordings = "SELECT id FROM media WHERE changed > 0";
  return {
    recordings: count("SELECT count(*) AS count FROM media WHERE changed > 0"),
    positions: count("SELECT count(*) AS count FROM media WHERE changed > 0 AND pos > 0"),
    listened: count("SELECT count(*) AS count FROM media WHERE changed > 0 AND flags & ? <> 0", mediaFlags.completed),
    bookmarks: count(`SELECT count(*) AS count FROM bookmark WHERE media IN (${recordings})`),
    notes: count(`SELECT count(*) AS count FROM note WHERE media IN (${recordings})`),
    chapters: count(`SELECT count(*) AS count FROM chapter WHERE media IN (${recordings})`),
    playlists: count("SELECT count(*) AS count FROM playlist"),
    sources: count("SELECT count(*) AS count FROM source"),
  };
}

/**
 * Joins a library file that the person opened into the library, with the rules of the exchange (`mergeSnapshot`): the later change wins and a second join changes nothing.
 * The caller owns the transaction: it ends it with ROLLBACK to show the numbers first, and with COMMIT to apply them.
 * `revive` is the present time in seconds when the person chose to take back rows that this library removed.
 */
export function joinFile(sql: Sql, file: Sql, options: { keep?: number; revive?: number } = {}): { changed: boolean; counts: JoinCounts } {
  const before = tableCounts(sql), tally = emptyTally();
  const changed = mergeSnapshot(sql, file, options.keep, { revive: options.revive, tally });
  return { changed, counts: { before, after: tableCounts(sql), tally } };
}
