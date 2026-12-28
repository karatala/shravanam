import type { Library } from "./data/model";

/** The parts of the application data on this device, in the order of Settings, Storage. The native hosts measure folders and give them these names. */
export const storageParts = ["database", "covers", "subtitles", "downloads", "cache", "copies", "models", "program", "browser", "other"] as const;
export type StoragePart = (typeof storageParts)[number];
/** usedBytes is the total when the host cannot measure the parts (a browser page). */
export type StorageUsage = { parts: Partial<Record<StoragePart, number>>; freeBytes?: number; usedBytes?: number };

const bytes = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
/** Keeps only the known parts with correct sizes, so an answer of a newer or damaged host cannot break the screen. */
export function readStorageUsage(input: unknown): StorageUsage {
  const source = input && typeof input === "object" ? input as { parts?: unknown; freeBytes?: unknown; usedBytes?: unknown } : {};
  const given = source.parts && typeof source.parts === "object" ? source.parts as Record<string, unknown> : {};
  const parts: Partial<Record<StoragePart, number>> = {};
  for (const part of storageParts) { const value = given[part]; if (bytes(value)) parts[part] = value; }
  return { parts, ...(bytes(source.freeBytes) ? { freeBytes: source.freeBytes } : {}), ...(bytes(source.usedBytes) ? { usedBytes: source.usedBytes } : {}) };
}
export function storageTotal(usage: StorageUsage) { return usage.usedBytes ?? storageParts.reduce((sum, part) => sum + (usage.parts[part] ?? 0), 0); }

const partNames: Record<StoragePart, [string, string]> = {
  database: ["Library file", "Файл библиотеки"], covers: ["Covers", "Обложки"], subtitles: ["Subtitles and texts", "Субтитры и тексты"], downloads: ["Downloads", "Загрузки"], cache: ["Cache", "Кэш"],
  copies: ["Copies from the library folder", "Копии из папки библиотеки"], models: ["Speech models", "Модели распознавания"], program: ["Download tools", "Программы для загрузки"], browser: ["Browser data", "Данные браузера"], other: ["Other", "Прочее"],
};
export function storagePartName(part: StoragePart, russian: boolean) { return partNames[part][russian ? 1 : 0]; }

/** A size in decimal units, the same as the download facts: "0.3 MB", "37 MB", "1.2 GB". */
export function formatStorageBytes(value: number, russian = false) {
  const gigabytes = value / 1e9, megabytes = value / 1e6;
  if (gigabytes >= 1) return `${gigabytes < 10 ? gigabytes.toFixed(1) : Math.round(gigabytes)} ${russian ? "ГБ" : "GB"}`;
  return `${megabytes < 10 ? megabytes.toFixed(1) : Math.round(megabytes)} ${russian ? "МБ" : "MB"}`;
}

export type LibraryCounts = { recordings: number; trashed: number; playlists: number; bookmarks: number; notes: number; texts: number; chapters: number; history: number };
/** How many records of each kind the library has. Recordings in Trash are counted apart. */
export function libraryCounts(library: Library | null | undefined): LibraryCounts {
  const counts: LibraryCounts = { recordings: 0, trashed: 0, playlists: 0, bookmarks: 0, notes: 0, texts: 0, chapters: 0, history: 0 };
  for (const record of library?.records ?? []) {
    if (record.kind === "media") counts.recordings++;
    else if (record.kind === "recording-state") { if (record.value.trashed) counts.trashed++; }
    else if (record.kind === "playlist") counts.playlists++;
    else if (record.kind === "bookmark") counts.bookmarks++;
    else if (record.kind === "note") counts.notes++;
    else if (record.kind === "text") counts.texts++;
    else if (record.kind === "chapter") counts.chapters++;
    else if (record.kind === "history") counts.history++;
  }
  counts.recordings = Math.max(0, counts.recordings - counts.trashed);
  return counts;
}
