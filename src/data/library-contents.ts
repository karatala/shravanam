import type { Library, RecordKind } from "./model";

/** What a person sees in a copy before restoring it. */
export type LibraryContents = { recordings: number; marks: number; notes: number; texts: number; covers: number; playlists: number; listened: number };
const groups: Partial<Record<RecordKind, keyof LibraryContents>> = { media: "recordings", bookmark: "marks", chapter: "marks", segment: "marks", note: "notes", text: "texts", image: "covers", playlist: "playlists", progress: "listened" };
export function libraryContents(library: Library): LibraryContents {
  const counts: LibraryContents = { recordings: 0, marks: 0, notes: 0, texts: 0, covers: 0, playlists: 0, listened: 0 }, seen = new Set<string>();
  // A copy can keep several versions of one record; it is one thing for the person.
  for (const record of library.records) { const group = groups[record.kind]; if (!group || seen.has(record.id)) continue; seen.add(record.id); counts[group]++; }
  return counts;
}
