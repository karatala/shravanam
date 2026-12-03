<script lang="ts">
  import { tick } from "svelte";
  import { mdiSort, mdiViewListOutline } from "@mdi/js";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { iconPaths, type IconName } from "./icon-paths";
  import { librarySortOptions, type LibrarySort } from "./library-sort";
  import type { LibraryView } from "./recording-card";

  let { russian, savedView, downloads, playlists, onnavigate, query = $bindable(""), searching = $bindable(false), view = "compact", onview, sort, onsort }: {
    russian: boolean; savedView: string; downloads: boolean; playlists: boolean; onnavigate: (tab: string) => void;
    query?: string; searching?: boolean; view?: LibraryView; onview: (view: LibraryView) => void; sort: LibrarySort; onsort: (sort: LibrarySort) => void;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const tabs: { value: string; label: string; icon: IconName }[] = $derived([
    { value: "materials", label: text("Materials", "Материалы"), icon: "library" },
    { value: "recent", label: text("Recent", "Недавние"), icon: "history" },
    ...(downloads ? [{ value: "downloads", label: text("Downloads", "Загрузки"), icon: "download" as const }] : []),
    ...(playlists ? [{ value: "feeds", label: text("Playlists", "Плейлисты"), icon: "playlist" as const }] : []),
    { value: "trash", label: text("Trash", "Корзина"), icon: "delete" },
  ]);
  let width = $state(0);
  let input: HTMLInputElement | undefined = $state();
  let toolbar: HTMLDivElement;
  let sortMenu = $state<UiContextMenu>();
  let viewMenu = $state<UiContextMenu>();
  const size = $derived(width ? Math.max(20, Math.min(28, Math.floor((width - 6 - 2 * (tabs.length - 1)) / (tabs.length + 3)))) : 26);
  const searchLabel = $derived(text("Search the library", "Поиск по библиотеке"));
  const sortLabel = $derived(text("Sort library", "Сортировка библиотеки"));
  const sortLabels = $derived({
    default: text("Default order", "Исходный порядок"), "title-asc": text("Title · A to Z", "Название · А–Я"), "title-desc": text("Title · Z to A", "Название · Я–А"),
    updated: text("Recently changed", "Недавно изменённые"), played: text("Recently played", "Недавно прослушанные"),
    listened: text("Most listened", "По времени прослушивания"), materials: text("Most saved materials", "По числу материалов"),
    tracks: text("Most tracks", "По числу записей"), "size-desc": text("Largest files", "Сначала большие файлы"),
    "size-asc": text("Smallest files", "Сначала маленькие файлы"), trashed: text("Recently removed", "Недавно удалённые"),
  });
  const viewLabel = $derived(text("Library layout", "Вид библиотеки"));
  const viewLabels = $derived({ compact: text("Cards", "Карточки"), covers: text("Large covers", "Крупные обложки"), text: text("Compact rows", "Компактные строки") });
  const viewIcons = { compact: iconPaths.list, covers: iconPaths.dashboard, text: mdiViewListOutline };
  const views: LibraryView[] = ["compact", "covers", "text"];

  async function openSearch() {
    searching = true;
    await tick();
    input?.focus();
  }
  async function closeSearch(clear: boolean) {
    if (clear) query = "";
    searching = false;
    await tick();
    toolbar.querySelector<HTMLButtonElement>("[data-library-search]")?.focus();
  }
</script>

<div class="library-header" bind:this={toolbar} bind:clientWidth={width}>
  {#if searching}
    <form role="search" onsubmit={event => { event.preventDefault(); input?.blur(); }}>
      <UiTextInput type="search" bind:input bind:value={query} maxlength={300} aria-label={searchLabel} placeholder={searchLabel} onkeydown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); void closeSearch(true); } }} />
      <UiButton label={text("Show results", "Показать результаты")} variant="icon" path={iconPaths.search} type="submit" {size} />
      <UiButton label={text("Close search", "Закрыть поиск")} variant="icon" path={iconPaths.close} onclick={() => closeSearch(true)} {size} />
    </form>
  {:else}
    <SegmentedControl label={text("Saved view", "Вид сохранённого")} value={savedView} {size} iconOnly options={tabs} onchange={onnavigate} />
    <div class="tools">
      <UiButton data-library-search label={query ? searchLabel + " · " + query : searchLabel} variant="icon" path={iconPaths.search} {size} active={!!query} onclick={openSearch} />
      <UiContextMenu bind:this={sortMenu} label={sortLabel} holdOnControls={false} actionsFor={() => librarySortOptions(savedView).map(mode => ({label: sortLabels[mode], path: mode === sort ? iconPaths.check : undefined, run: () => onsort(mode)}))}>
        <UiButton label={sortLabel} title={sortLabel + " · " + sortLabels[sort]} variant="icon" path={mdiSort} active={sort !== "default"} aria-haspopup="menu" {size} onclick={event => sortMenu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} />
      </UiContextMenu>
      <UiContextMenu bind:this={viewMenu} label={viewLabel} holdOnControls={false} actionsFor={() => views.map(mode => ({label: viewLabels[mode], path: mode === view ? iconPaths.check : viewIcons[mode], run: () => onview(mode)}))}>
        <UiButton variant="icon" {size} label={viewLabel} title={viewLabel + " · " + viewLabels[view]} path={viewIcons[view]} aria-haspopup="menu" onclick={event => viewMenu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} />
      </UiContextMenu>
    </div>
  {/if}
</div>

<style>
  .library-header, form, .tools { display: flex; align-items: center; min-width: 0; }
  .library-header { justify-content: space-between; gap: 4px; min-height: var(--ui-tab-button-height, 26px); margin-bottom: 6px; }
  form { width: 100%; gap: 2px; }
  .tools { flex: none; }
  .library-header :global(.ui-segmented-group) { flex-wrap: nowrap; gap: 1px; }
</style>
