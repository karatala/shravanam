export const librarySortModes = ["default", "title-asc", "title-desc", "updated", "played", "listened", "materials", "tracks", "size-desc", "size-asc", "trashed"] as const;
export type LibrarySort = typeof librarySortModes[number];
type SortMetric = "updated" | "played" | "listened" | "materials" | "tracks" | "bytes" | "trashed";
type LibrarySortMetrics = Partial<Record<SortMetric, number>>;

const baseModes = ["default", "title-asc", "title-desc"] as const;
const tabMetrics: Record<string, readonly LibrarySort[]> = {
  materials: ["played", "listened", "updated", "materials"],
  recent: ["played", "listened"],
  downloads: ["size-desc", "size-asc"],
  feeds: ["updated", "tracks"],
  trash: ["trashed"],
  authors: ["tracks", "listened"],
};
export function librarySortOptions(tab: string): readonly LibrarySort[] {
  return [...baseModes, ...(tabMetrics[tab] ?? [])];
}

export function sortLibraryItems<T>(items: T[], sort: LibrarySort, title: (item: T) => string, russian: boolean, metrics?: (item: T) => LibrarySortMetrics): T[] {
  if (sort === "default") return items;
  if (sort === "title-asc" || sort === "title-desc") {
    const collator = new Intl.Collator(russian ? "ru" : "en", { numeric: true, sensitivity: "base" });
    const direction = sort === "title-asc" ? 1 : -1;
    return items.map(item => ({ item, title: title(item) }))
      .sort((first, second) => direction * collator.compare(first.title, second.title))
      .map(entry => entry.item);
  }
  if (!metrics) return items;
  const metric = sort === "size-asc" || sort === "size-desc" ? "bytes" : sort;
  const direction = sort === "size-asc" ? 1 : -1;
  return items.map(item => ({ item, value: metrics(item)[metric] }))
    .sort((first, second) => {
      if (first.value === undefined) return second.value === undefined ? 0 : 1;
      if (second.value === undefined) return -1;
      return direction * (first.value - second.value);
    })
    .map(entry => entry.item);
}

const sortStorageKey = "shravanam-library-sort";
export function readLibrarySort(tab: string): LibrarySort {
  try {
    const saved = localStorage.getItem(`${sortStorageKey}:${tab}`) ?? localStorage.getItem(sortStorageKey);
    return librarySortOptions(tab).find(mode => mode === saved) ?? "default";
  } catch { return "default"; }
}

export function saveLibrarySort(tab: string, value: LibrarySort) {
  try { localStorage.setItem(`${sortStorageKey}:${tab}`, value); } catch { /* The choice applies for this session. */ }
}
