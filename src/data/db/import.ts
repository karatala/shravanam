import { canonical, type Library, type LibraryRecord } from "../model";
import type { ConvertedFile } from "./convert";

type SavedFile = { folder: ConvertedFile["folder"]; name: string };
/** Which files of a converted library are written, and which saved files they replace. A recording keeps one cover. With `replace` the converted files win. */
export function joinedFiles(files: ConvertedFile[], saved: SavedFile[], replace: boolean): { write: ConvertedFile[]; remove: SavedFile[] } {
  const place = (file: SavedFile) => `${file.folder}/${file.folder === "covers" ? file.name.replace(/\.[a-z]+$/, "") : file.name}`, taken = new Set(saved.map(place));
  const write = files.filter(file => replace || !taken.has(place(file))), names = new Set(write.map(file => `${file.folder}/${file.name}`)), places = new Set(write.map(place));
  return { write, remove: saved.filter(file => places.has(place(file)) && !names.has(`${file.folder}/${file.name}`)) };
}

/** What an import changes in the library. */
export function importCounts(current: Library, next: Library) {
  const before = new Map(current.records.map(record => [record.id, record])), compared = next.records.filter(record => record.kind !== "settings"), added = compared.filter(record => !before.has(record.id)).length;
  const text = (record: LibraryRecord) => canonical(record.kind === "history" ? { ...record.value, startedAt: 0, endedAt: 0 } : record.value);
  const conflicts = compared.filter(record => { const saved = before.get(record.id); return saved && text(saved) !== text(record); }).length;
  return { added, conflicts, duplicates: compared.length - added - conflicts };
}
