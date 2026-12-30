/** One row of a selection stroke in the markers list: a marker or a chapter. */
export type StrokeRow = { kind: "marker" | "chapter"; id: string };

const same = (first: StrokeRow, second: StrokeRow) => first.kind === second.kind && first.id === second.id;

/** The rows from the first row of a stroke to the row under the finger, in list order, in both directions. Empty when one of them is not in the list. */
export function strokeRange(rows: readonly StrokeRow[], from: StrokeRow, to: StrokeRow): StrokeRow[] {
  const start = rows.findIndex(row => same(row, from)), end = rows.findIndex(row => same(row, to));
  if (start < 0 || end < 0) return [];
  return rows.slice(Math.min(start, end), Math.max(start, end) + 1);
}

/** The new checked ids of one kind: the stroke sets its rows to its value, and every other row keeps its state from before the stroke. */
export function strokeChecked(base: readonly string[], ids: readonly string[], value: boolean): string[] {
  return value ? [...new Set([...base, ...ids])] : base.filter(id => !ids.includes(id));
}
