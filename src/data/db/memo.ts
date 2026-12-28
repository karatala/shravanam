import { appendParagraph, noteParagraph } from "../note-text";
import { hasTable, type Sql } from "./schema";

/**
 * One note of a recording or a playlist and the description of a playlist (owner decision of 2026-12-28): plain text without a time, one row for each owner and role, as the description of a recording.
 * `original` is the text of the site and `edited` the text of the person; a note has only `edited`. An empty note keeps its row with an empty text, so the exchange carries the removal.
 * `memoTable` and `memoFoldTable` in schema.ts are the tables.
 * The earlier table `note` stays as it was, because earlier versions read and write it. Its rows go into the note of their recording one time (`foldLegacyNotes`), and `memo_fold` remembers which rows did,
 * so a note that an earlier version adds later also comes in, and none comes in twice. `memo_fold` travels with the library, so two devices fold one row only once.
 */
export const memoRoles = { note: 0, description: 1 } as const;
export type MemoRow = { original: string; edited: string | null; changed: number };
export const memoText = (row: Pick<MemoRow, "original" | "edited">) => row.edited ?? row.original;

/**
 * Puts each row of `note` that is not in the note of its recording yet at the end of that note: notes without a time first, then by time, then in the order of their creation.
 * The result is the same on each device for the same rows, and its date is the latest date of these rows, so two devices that fold the same rows get equal rows and no conflict.
 * A row that an earlier version changed after the fold comes again as a new paragraph, so its change is not lost. Gives the number of folded rows.
 */
export function foldLegacyNotes(sql: Sql): number {
  if (!hasTable(sql, "memo") || !hasTable(sql, "memo_fold")) return 0;
  const rows = sql.all<{ media: number; added: number; time: number | null; text: string; quote: string | null; changed: number }>("SELECT note.media, note.added, note.time, note.text, note.quote, note.changed FROM note LEFT JOIN memo_fold ON memo_fold.media = note.media AND memo_fold.added = note.added WHERE memo_fold.changed IS NULL OR note.changed > memo_fold.changed ORDER BY note.media, note.time IS NOT NULL, note.time, note.added");
  let idx = 0;
  while (idx < rows.length) {
    const media = rows[idx].media, group: typeof rows = [];
    while (idx < rows.length && rows[idx].media === media) group.push(rows[idx++]);
    const saved = sql.all<MemoRow>("SELECT original, edited, changed FROM memo WHERE media = ? AND role = ?", media, memoRoles.note)[0];
    const text = group.reduce((result, row) => appendParagraph(result, noteParagraph(row.time, row.quote, row.text)), saved ? memoText(saved) : "");
    const changed = Math.max(saved?.changed ?? 0, ...group.map(row => row.changed));
    sql.run("INSERT INTO memo (media, role, original, edited, changed) VALUES (?, ?, '', ?, ?) ON CONFLICT (media, role) DO UPDATE SET edited = excluded.edited, changed = excluded.changed", media, memoRoles.note, text, changed);
    for (const row of group) sql.run("INSERT INTO memo_fold VALUES (?, ?, ?) ON CONFLICT (media, added) DO UPDATE SET changed = excluded.changed", media, row.added, row.changed);
  }
  return rows.length;
}
