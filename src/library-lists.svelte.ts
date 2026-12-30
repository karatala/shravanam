import { readLibraryView, readSeparateLibraryViews, saveLibraryView, saveSeparateLibraryViews } from "./library-layout";
import { readLibrarySort, saveLibrarySort, type LibrarySort } from "./library-sort";
import type { LibraryView } from "./recording-card";

/** The layout (cards, covers, rows) and the sort order of the Library tabs, kept on this device. savedView gives the open tab. */
export function createLibraryLists(savedView: () => string) {
  let separateLibraryViews = $state(readSeparateLibraryViews());
  let commonLibraryView = $state(readLibraryView()), tabLibraryViews = $state<Record<string, LibraryView>>({});
  const libraryView = $derived(separateLibraryViews ? tabLibraryViews[savedView()] ?? readLibraryView(savedView()) : commonLibraryView);
  function chooseLibraryView(view: LibraryView) {
    if (separateLibraryViews) tabLibraryViews[savedView()] = view;
    else commonLibraryView = view;
    saveLibraryView(view, separateLibraryViews ? savedView() : undefined);
  }
  function setSeparateLibraryViews(enabled: boolean) {
    if (!enabled) {
      commonLibraryView = libraryView;
      saveLibraryView(commonLibraryView);
    }
    separateLibraryViews = enabled;
    saveSeparateLibraryViews(enabled);
  }
  let librarySorts = $state<Record<string, LibrarySort>>({});
  const librarySort = $derived(librarySorts[savedView()] ?? readLibrarySort(savedView()));
  function chooseLibrarySort(mode: LibrarySort) {
    librarySorts[savedView()] = mode;
    saveLibrarySort(savedView(), mode);
  }
  return { get separate() { return separateLibraryViews; }, get view() { return libraryView; }, get sort() { return librarySort; }, chooseView: chooseLibraryView, setSeparate: setSeparateLibraryViews, chooseSort: chooseLibrarySort };
}
