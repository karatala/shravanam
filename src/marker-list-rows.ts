/** One entry of the marker list: a single row, or a run of quiet rows (pauses and rewinds) that follow each other. */
export type MarkerListEntry<Row> = { type: "row"; row: Row } | { type: "run"; key: string; rows: Row[] };

/** Most icons that a collapsed run shows; the rest is a "+N" count. */
export const runIconLimit = 7;

/** Rows in time order become entries. Two or more quiet rows next to each other become one run; a single quiet row stays a row. Without grouping every row is its own entry. */
export function markerListEntries<Row>(rows: readonly Row[], quiet: (row: Row) => boolean, keyOf: (row: Row) => string, grouping: boolean): MarkerListEntry<Row>[] {
  if (!grouping) return rows.map(row => ({ type: "row", row }));
  const entries: MarkerListEntry<Row>[] = [];
  let run: Row[] = [];
  const flush = () => {
    if (run.length > 1) entries.push({ type: "run", key: keyOf(run[0]!), rows: run });
    else if (run.length) entries.push({ type: "row", row: run[0]! });
    run = [];
  };
  for (const row of rows) {
    if (quiet(row)) { run.push(row); continue; }
    flush();
    entries.push({ type: "row", row });
  }
  flush();
  return entries;
}
