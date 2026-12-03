<script lang="ts">
  import { tick } from "svelte";
  import { mdiSort } from "@mdi/js";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { iconPaths, type IconName } from "./icon-paths";
  import { librarySortModes, type LibrarySort } from "./library-sort";

  let { russian, savedView, downloads, playlists, onnavigate, query = $bindable(""), view = $bindable("compact"), sort = $bindable("default") }: {
    russian: boolean; savedView: string; downloads: boolean; playlists: boolean; onnavigate: (tab: string) => void;
    query?: string; view?: "compact" | "covers"; sort?: LibrarySort;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const tabs: { value: string; label: string; icon: IconName }[] = $derived([
    { value: "materials", label: text("Materials", "Материалы"), icon: "library" },
    { value: "recent", label: text("Recent", "Недавние"), icon: "history" },
    ...(downloads ? [{ value: "downloads", label: text("Downloads", "Загрузки"), icon: "download" as const }] : []),
    ...(playlists ? [{ value: "feeds", label: text("Playlists", "Плейлисты"), icon: "playlist" as const }] : []),
    { value: "trash", label: text("Trash", "Корзина"), icon: "delete" },
  ]);
  let searching = $state(false), width = $state(0);
  let input: HTMLInputElement | undefined = $state();
  let toolbar: HTMLDivElement;
  let sortMenu = $state<UiContextMenu>();
  const size = $derived(width ? Math.max(20, Math.min(28, Math.floor((width - 6 - 2 * (tabs.length - 1)) / (tabs.length + 3)))) : 26);
  const searchLabel = $derived(text("Search the library", "Поиск по библиотеке"));
  const sortLabel = $derived(text("Sort library", "Сортировка библиотеки"));
  const labels = $derived({ default: text("Default order", "Исходный порядок"), "title-asc": text("Title · A to Z", "Название · А–Я"), "title-desc": text("Title · Z to A", "Название · Я–А") });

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
  function chooseSort(mode: LibrarySort) {
    sort = mode;
    try { localStorage.setItem("shravanam-library-sort", mode); } catch { /* The choice applies for this session. */ }
  }
</script>

<div class="library-header" bind:this={toolbar} bind:clientWidth={width}>
  {#if searching}
    <form role="search" onsubmit={event => {event.preventDefault(); void closeSearch(false);}}>
      <UiTextInput type="search" bind:input bind:value={query} maxlength={300} aria-label={searchLabel} placeholder={searchLabel} onkeydown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); void closeSearch(true); } }} />
      <UiButton label={text("Show results", "Показать результаты")} variant="icon" path={iconPaths.search} type="submit" {size} />
      <UiButton label={text("Close search", "Закрыть поиск")} variant="icon" path={iconPaths.close} onclick={() => closeSearch(true)} {size} />
    </form>
  {:else}
    <SegmentedControl label={text("Saved view", "Вид сохранённого")} value={savedView} {size} iconOnly options={tabs} onchange={onnavigate} />
    <div class="tools">
      <UiButton data-library-search label={query ? searchLabel + " · " + query : searchLabel} variant="icon" path={iconPaths.search} {size} active={!!query} onclick={openSearch} />
      <UiContextMenu bind:this={sortMenu} label={sortLabel} holdOnControls={false} actionsFor={() => librarySortModes.map(mode => ({label: labels[mode], path: mode === sort ? iconPaths.check : undefined, run: () => chooseSort(mode)}))}>
        <UiButton label={sortLabel} title={sortLabel + " · " + labels[sort]} variant="icon" path={mdiSort} active={sort !== "default"} aria-haspopup="menu" {size} onclick={event => sortMenu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} />
      </UiContextMenu>
      <UiButton variant="icon" {size} label={view === "compact" ? text("Large covers", "Крупные обложки") : text("Compact list", "Компактный список")} path={iconPaths[view === "compact" ? "dashboard" : "list"]} onclick={() => view = view === "compact" ? "covers" : "compact"} />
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
