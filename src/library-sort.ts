export const librarySortModes = ["default", "title-asc", "title-desc"] as const;
export type LibrarySort = typeof librarySortModes[number];

export function sortLibraryItems<T>(items: T[], sort: LibrarySort, title: (item: T) => string, russian: boolean): T[] {
  if (sort === "default") return items;
  const collator = new Intl.Collator(russian ? "ru" : "en", { numeric: true, sensitivity: "base" });
  const direction = sort === "title-asc" ? 1 : -1;
  return items.map(item => ({ item, title: title(item) }))
    .sort((a, b) => direction * collator.compare(a.title, b.title))
    .map(entry => entry.item);
}

export function readLibrarySort(): LibrarySort {
  try {
    const saved = localStorage.getItem("shravanam-library-sort");
    return librarySortModes.find(mode => mode === saved) ?? "default";
  } catch { return "default"; }
}
