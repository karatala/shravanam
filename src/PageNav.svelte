<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import PageTabsDialog from "./PageTabsDialog.svelte";
  import { appPageIcons, appPageLabel, splitPages, tabPreferences, type AppPageId } from "./app-pages";
  import { iconPaths } from "./icon-paths";

  /** The page tabs with Back at the left and the menu of the other pages at the right. */
  let { russian, currentPage, available, canGoBack, height = $bindable(0), onback, onopen, onbrowser, browserDisabled }: {
    russian: boolean; currentPage: AppPageId | undefined; available: (page: AppPageId) => boolean; canGoBack: boolean; height?: number;
    onback: () => void; onopen: (page: AppPageId) => void;
    /** Opens the Browser; absent when this host has none. */
    onbrowser?: () => void; browserDisabled: boolean;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let navigationWidth = $state(0);
  const pageSplit = $derived(splitPages($tabPreferences, available));
  // All page tabs stay in one row: each one takes its size and a 2px gap between the two 26px side slots.
  // Page tabs are medium (26 px) and small (22 px) only when the row has no room for medium tabs.
  const navigationPixels = $derived(navigationWidth > 0 && Math.floor((navigationWidth - 50) / Math.max(1, pageSplit.tabs.length)) - 2 < 26 ? 22 : 26);
  const navigationSize = $derived(navigationPixels === 26 ? "medium" : "small");
  let pageMenu = $state<{ openFromTrigger: (trigger: HTMLElement, keyboard: boolean) => boolean }>();
  let tabsDialogOpen = $state(false);
  function pageMenuActions() {
    return [
      ...pageSplit.menu.map(page => ({ label: appPageLabel(page, russian), path: iconPaths[page === currentPage ? "check" : appPageIcons[page]], run: () => onopen(page) })),
      ...(onbrowser ? [{ label: text("Browser", "Браузер"), path: iconPaths.globe, disabled: browserDisabled, run: onbrowser }] : []),
      { separator: true as const },
      { label: text("Customize tabs", "Настроить вкладки"), path: iconPaths.dashboard, run: () => { tabsDialogOpen = true; } },
    ];
  }
</script>

<nav data-ui-owner="PageNav" class="page-nav" bind:clientWidth={navigationWidth} bind:clientHeight={height} aria-label={text("Pages", "Страницы")}><div class="nav-back"><UiButton size="medium" label={text("Back in app", "Назад по приложению")} path={iconPaths.back} variant="icon" disabled={!canGoBack} onclick={onback} /></div>
  <div class="nav-strip"><div class="nav-tabs">
  <UiSegmentedGroup label={text("Pages", "Страницы")} class="is-compact" hover="color">
    {#each pageSplit.tabs as page (page)}
      <UiSegmentedButton label={appPageLabel(page, russian)} text={appPageLabel(page, russian)} path={iconPaths[appPageIcons[page]]} active={currentPage === page} current="page" labelMode="icons" size={navigationSize} onclick={() => onopen(page)} />
    {/each}
  </UiSegmentedGroup>
  </div></div>
  <div class="nav-menu"><UiContextMenu bind:this={pageMenu} label={text("Menu", "Меню")} holdOnControls={false} actionsFor={pageMenuActions}><UiButton size="medium" label={text("Menu", "Меню")} path={iconPaths.menu} variant="icon" active={!!currentPage && pageSplit.menu.includes(currentPage)} aria-haspopup="menu" onclick={event => pageMenu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} /></UiContextMenu></div>
</nav>
{#if tabsDialogOpen}<PageTabsDialog {russian} {available} onclose={() => tabsDialogOpen = false} />{/if}

<style>
  .nav-back { position: absolute; left: 0; top: 50%; transform: translateY(-50%); }
  .nav-menu { position: absolute; right: 0; top: 50%; transform: translateY(-50%); }
  .page-nav { display: flex; align-items: center; gap: var(--app-space-1); position: sticky; top: var(--app-safe-top); z-index: 25; width: 100%; max-width: 100%; margin-bottom: var(--app-space-2); padding: var(--app-space-1) var(--karatala-control-medium); }
  .page-nav::before { content: ""; position: absolute; inset-block: 0; left: calc(-1 * max(var(--app-page-inset), var(--app-safe-left))); right: calc(-1 * max(var(--app-page-inset), var(--app-safe-right))); z-index: -1; background: var(--karatala-color-background); pointer-events: none; }
  .nav-tabs { width: auto; }
  .nav-strip { width: fit-content; min-width: 0; max-width: 100%; margin: 0 auto; }
  @media (max-width: 300px) { .page-nav { gap: 0; } }
</style>
