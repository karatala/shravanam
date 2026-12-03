<script lang="ts">
  import { tick } from "svelte";
  import { mdiSort, mdiViewListOutline } from "@mdi/js";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import UiWheelButton from "@karatala/ui-rachana/UiWheelButton.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { iconPaths, type IconName } from "./icon-paths";
  import { librarySortOptions, type LibrarySort } from "./library-sort";
  import type { LibraryView } from "./recording-card";

  let { russian, savedView, downloads, playlists, onnavigate, query = $bindable(""), searching = $bindable(false), view = "compact", onview, sort, onsort, middleAction }: {
    russian: boolean; savedView: string; downloads: boolean; playlists: boolean; onnavigate: (tab: string) => void;
    query?: string; searching?: boolean; view?: LibraryView; onview: (view: LibraryView) => void; sort: LibrarySort; onsort: (sort: LibrarySort) => void;
    middleAction?: { label: string; title: string; path: string; disabled: boolean; run: () => void };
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
  const size = $derived(width > 0 && width < 220 ? 22 : 26);
  const caption = $derived(tabs.find(tab => tab.value === savedView)?.label ?? text("Library", "Библиотека"));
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
  const viewOptions = $derived(views.map(value => ({ value, label: viewLabels[value], path: viewIcons[value] })));

  async function openSearch() {
    searching = true;
    await tick();
    input?.focus();
  }
  async function closeSearch() {
    query = "";
    searching = false;
    await tick();
    toolbar.querySelector<HTMLButtonElement>("[data-library-search]")?.focus();
  }
</script>

<div class="library-header" bind:this={toolbar} bind:clientWidth={width}>
  <div class="section-row">
    <span class="caption" title={caption}>{caption}</span>
    <SegmentedControl label={text("Saved view", "Вид сохранённого")} value={savedView} {size} iconOnly options={tabs} onchange={onnavigate} />
  </div>
  <div class="tools" class:with-middle={!!middleAction}>
      {#if searching}
        <form role="search" onsubmit={event => { event.preventDefault(); input?.blur(); }}>
          <UiTextInput type="search" bind:input bind:value={query} maxlength={300} aria-label={searchLabel} placeholder={searchLabel} onkeydown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); void closeSearch(); } }} />
          <UiButton label={text("Close search", "Закрыть поиск")} variant="icon" path={iconPaths.close} onclick={closeSearch} {size} />
        </form>
      {:else}
        <div class="search-slot"><UiButton data-library-search label={searchLabel} variant="icon" path={iconPaths.search} {size} onclick={openSearch} /></div>
      {/if}
      {#if middleAction}
        <UiButton label={middleAction.label} title={middleAction.title} path={middleAction.path} disabled={middleAction.disabled}
          text={width >= 240 ? middleAction.label : undefined} variant={width >= 240 ? "control" : "icon"} onclick={middleAction.run} />
      {/if}
      <div class="display-actions">
        <UiContextMenu bind:this={sortMenu} label={sortLabel} holdOnControls={false} actionsFor={() => librarySortOptions(savedView).map(mode => ({label: sortLabels[mode], path: mode === sort ? iconPaths.check : undefined, run: () => onsort(mode)}))}>
          <UiButton label={sortLabel} title={sortLabel + " · " + sortLabels[sort]} variant="icon" path={mdiSort} active={sort !== "default"} aria-haspopup="menu" {size} onclick={event => sortMenu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} />
        </UiContextMenu>
        <UiWheelButton cycleOnClick {size} label={viewLabel} value={view} options={viewOptions} onchange={value => onview(value as LibraryView)} />
      </div>
  </div>
</div>

<style>
  .library-header { display: grid; gap: 4px; min-width: 0; margin-bottom: 6px; }
  .section-row, form, .tools, .display-actions { display: flex; align-items: center; min-width: 0; gap: 4px; }
  .tools.with-middle { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); }
  .display-actions { justify-self: end; flex: none; }
  .caption, form, .search-slot { flex: 1; min-width: 0; }
  .caption { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-transform: uppercase; letter-spacing: .04em; font-size: 11px; color: var(--ui-accent); }
  form :global(input) { flex: 1; min-width: 0; }
  .library-header :global(.ui-segmented-group) { flex-wrap: nowrap; gap: 1px; }
</style>
