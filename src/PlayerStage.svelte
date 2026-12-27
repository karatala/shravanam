<script lang="ts">
  import type { Snippet } from "svelte";
  import DetailsTabs from "./DetailsTabs.svelte";
  import type { DetailsOption, DetailsTab } from "./details-tabs";
  import { uiScale } from "./ui-scale";
  import { playerPanelWidth, playerStageMode, shortStageHeight, type PlayerStageMode } from "./player-stage";

  /**
   * The frame of the Player tab. On a phone it is one column and the page scrolls. On a tablet or a wide window it fills the window height:
   * the player stays in place and the markers and queue panels scroll by themselves. The markers list stays the one PlaybackTimeline instance:
   * this frame only places it with the grid, so drafts, scrolling and focus survive a change of window size.
   * The recording details tabs (owner choice of 2026-12-27) sit under the player on a phone and at the top of the right panel in a wide window.
   */
  let { russian, enabled, withCover, video, mode = $bindable("phone"), short = $bindable(false), queue, children, options = [], tab, ontab, details, detailsTop = 0, barHeight = $bindable(0) }: {
    russian: boolean;
    /** A recording or its timeline is shown; the empty player keeps the phone layout. */
    enabled: boolean;
    withCover: boolean; video: boolean;
    mode?: PlayerStageMode;
    /** A wide layout in a short window (a phone on its side): no cover and one control row. */
    short?: boolean;
    /** The queue as a docked panel; absent when the player has no queue. */
    queue?: Snippet;
    children: Snippet;
    /** The details tabs that this Player shows; Chapters and Bookmarks are the marker list of the timeline. */
    options?: DetailsOption[];
    tab?: DetailsTab;
    ontab?: (tab: DetailsTab) => void;
    /** Description, Comments, Subtitles and Notes. */
    details?: Snippet;
    /** On a phone the tabs stick under the player block: the height of the page navigation and that block. */
    detailsTop?: number;
    barHeight?: number;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let width = $state(0), height = $state(0), top = $state(0);
  let layout: HTMLDivElement;
  const wide = $derived(mode !== "phone");
  const shown = $derived(enabled && options.length > 0);
  const bodyTab = $derived(tab === "description" || tab === "comments" || tab === "subtitles" || tab === "notes");
  const emptyMarks = $derived((tab === "chapters" || tab === "bookmarks") && !!options.find(option => option.value === tab)?.empty);

  $effect(() => {
    const zoom = $uiScale / 100, viewport = window.visualViewport;
    const measure = () => { width = (viewport?.width ?? window.innerWidth) / zoom; height = (viewport?.height ?? window.innerHeight) / zoom; };
    measure();
    window.addEventListener("resize", measure);
    viewport?.addEventListener("resize", measure);
    return () => { window.removeEventListener("resize", measure); viewport?.removeEventListener("resize", measure); };
  });
  // Without a queue a very wide window has nothing for the third column, so it keeps two columns.
  $effect(() => { const next = enabled ? playerStageMode(width, height) : "phone"; mode = next === "triple" && !queue ? "split" : next; });
  $effect(() => { short = enabled && width > height && height < shortStageHeight; });
  // The frame ends at the bottom of the window, so the page itself does not scroll.
  $effect(() => { if (wide && width && height) top = layout.offsetTop; });
</script>

<div bind:this={layout} class="player-layout {mode}" class:wide class:low={wide && height < 600} class:short class:with-cover={withCover} class:with-video={video} class:details={shown} data-tab={shown ? tab : undefined}
  style:--stage-top={`${top}px`} style:--stage-panel={`${playerPanelWidth(mode, width, height)}px`} style:--details-top={`${detailsTop}px`} style:--details-bar={`${barHeight}px`}>
  {#if wide}<div class="side-surface" aria-hidden="true"></div>{/if}
  {@render children()}
  {#if shown}
    <div class="details-head" bind:offsetHeight={barHeight}><DetailsTabs {russian} {options} value={tab} onchange={value => ontab?.(value)} /></div>
    {#if emptyMarks}<p class="details-empty">{tab === "chapters" ? text("No chapters yet. Press + to add a chapter at the current time.", "Глав пока нет. Нажмите +, чтобы добавить главу на текущей позиции.") : text("No bookmarks yet. Press + to add one at the current time.", "Закладок пока нет. Нажмите +, чтобы добавить закладку на текущей позиции.")}</p>{/if}
    {#if details}<div class="details-body" class:off={!bodyTab}>{@render details()}</div>{/if}
  {/if}
  {#if queue && (wide || shown && tab === "queue")}<div class="side-queue" class:off={mode !== "triple" && tab !== "queue"}>{@render queue()}</div>{/if}
</div>

<style>
  .player-layout { display: grid; align-items: start; gap: var(--app-space-2); }
  @container (min-width: 680px) {
    .player-layout.with-cover:not(.wide) { grid-template-columns: minmax(180px, 26%) minmax(0, 1fr); column-gap: 20px; }
    .with-cover:not(.wide) :global(.listening) { display: contents; }
    .with-cover:not(.wide) :global(.listening .player-dock) { grid-column: 2; grid-row: 1; }
    .with-cover:not(.wide) :global(.listening .marker-list), .with-cover:not(.wide) :global(.player-status), .with-cover:not(.wide) > .details-head, .with-cover:not(.wide) > .details-body, .with-cover:not(.wide) > .details-empty, .with-cover:not(.wide) > .side-queue { grid-column: 1 / -1; }
  }

  /* Wide layouts: the frame is as high as the rest of the window. Rows 2 and 6 take the free height, so the player stays in the middle of its column. */
  .wide { --stage-surface: color-mix(in srgb, var(--karatala-color-surface) 75%, var(--karatala-color-background)); --stage-player: 760px; box-sizing: border-box; height: max(320px, calc(var(--app-viewport-height, 100dvh) - var(--stage-top) - var(--app-safe-bottom, 0px) - var(--app-space-3))); align-items: stretch; gap: 0 var(--app-space-4); overflow: hidden; }
  .wide.triple, .wide.with-video { --stage-player: 960px; }
  .split { grid-template-columns: minmax(0, 1fr) var(--stage-panel); grid-template-rows: auto minmax(0, 1fr) auto auto auto minmax(0, 1fr); grid-template-areas: ". head" ". panel" "art panel" "dock panel" "status panel" ". panel"; }
  .triple { grid-template-columns: 340px minmax(0, 1fr) var(--stage-panel); grid-template-rows: auto minmax(0, 1fr) auto auto auto minmax(0, 1fr); grid-template-areas: "queue . head" "queue . panel" "queue art panel" "queue dock panel" "queue status panel" "queue . panel"; }
  .stacked { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto auto auto minmax(0, 1fr); grid-template-areas: "art" "dock" "status" "head" "panel"; row-gap: 0; }
  .wide :global(.listening) { display: contents; }
  /* The cover keeps 16:9 and takes at most about a third of the window height, so the controls stay on the first screen; the editor button stays on its corner. */
  .wide > :global(.recording-art), .wide > :global(video) { --stage-art: max(80px, calc(var(--app-viewport-height, 100dvh) * .36 - 60px)); grid-area: art; justify-self: center; width: min(100%, var(--stage-player), calc(var(--stage-art) * 16 / 9)); max-height: var(--stage-art); margin: 0 0 12px; border-radius: 8px; }
  .wide :global(.listening .player-dock) { grid-area: dock; position: relative; top: auto; justify-self: center; width: min(100%, var(--stage-player)); min-width: 0; }
  .wide :global(.listening .player-status) { grid-area: status; justify-self: center; width: min(100%, var(--stage-player)); }
  .wide :global(.listening .marker-list) { grid-area: panel; position: relative; z-index: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; padding: 0 var(--app-space-2) var(--app-space-2); }
  .wide :global(.listening .marker-tools) { top: 0; background: var(--stage-surface); }
  /* Marker rows and the swipe layer under them cover with the page color; in the panel that is the panel color. */
  .wide :global(.listening .marker-cards) { --karatala-color-background: var(--stage-surface); }
  .stacked :global(.listening .player-status) { margin-bottom: var(--app-space-2); }
  /* Panel proportions of mockup E (sizes times --app-mockup-scale): rows from 33 px (27 px inside a group), a 33 px filter and tabs; the text keeps the application sizes. Set here, so the phone list keeps its sizes. */
  .wide { --m: var(--app-mockup-scale); }
  .wide :global(.listening .marker-list .chapter-row .chapter-item) { min-height: calc(44px * var(--m)); }
  .wide :global(.listening .marker-list .marker-cards article) { min-height: calc(44px * var(--m)); }
  .wide :global(.listening .marker-list .marker-cards.indent article), .wide :global(.listening .marker-list .run-row .quiet-run) { min-height: calc(36px * var(--m)); }
  .wide :global(.listening .marker-tools) { min-height: calc(44px * var(--m)); }
  .wide :global(.listening .marker-filter .ui-button) { height: calc(44px * var(--m)) !important; min-height: calc(44px * var(--m)) !important; }

  /* Phone: the player block, the status line, the details tabs and the content of the chosen tab, one under the other; the tabs stick under the player block. */
  .details:not(.wide) :global(.listening) { display: contents; }
  .details:not(.wide) :global(.listening .player-status) { order: 1; }
  .details:not(.wide) > .details-head { order: 2; position: sticky; top: calc(var(--app-safe-top) + var(--details-top)); z-index: 19; padding: var(--app-space-half) 0; background: var(--karatala-color-background); }
  .details:not(.wide) :global(.listening .marker-list), .details:not(.wide) > .details-body, .details:not(.wide) > .details-empty, .details:not(.wide) > .side-queue { order: 3; min-width: 0; }
  .details:not(.wide) > .side-queue { display: flex; flex-direction: column; height: max(320px, calc(var(--app-viewport-height, 100dvh) - var(--details-top) - var(--details-bar) - var(--app-safe-bottom, 0px) - 16px)); }
  .details:not(.wide) > .off { display: none; }
  .details:not(.wide):not([data-tab="chapters"]):not([data-tab="bookmarks"]) :global(.listening .marker-list) { display: none; }
  .details-empty { margin: var(--app-space-2) var(--app-space-2); color: var(--karatala-color-muted); font-size: var(--ui-font-small); }

  /* The panel surface lies under the details tabs and the content; a tab that is not chosen keeps its place and scrolling but is not shown. */
  .side-surface { grid-column: -2 / -1; grid-row: 1 / -1; border-radius: var(--app-radius-panel); background: var(--stage-surface); }
  .stacked .side-surface { grid-row: 4 / -1; }
  .wide > .details-head { grid-area: head; position: relative; z-index: 1; min-width: 0; padding: var(--app-space-2) var(--app-space-2) var(--app-space-half); }
  .wide > .details-head :global(.details-tabs .ui-button) { height: calc(44px * var(--app-mockup-scale)) !important; min-height: calc(44px * var(--app-mockup-scale)) !important; }
  .wide > .details-empty { grid-area: panel; position: relative; z-index: 1; margin: var(--app-space-2) var(--app-space-3); }
  .wide > .details-body { grid-area: panel; position: relative; z-index: 1; min-width: 0; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; padding: 0 var(--app-space-2) var(--app-space-2); }
  .wide > .details-body { --karatala-color-background: var(--stage-surface); }
  .wide > .off { visibility: hidden; }
  .wide.details:not([data-tab="chapters"]):not([data-tab="bookmarks"]) :global(.listening .marker-list) { visibility: hidden; }
  .wide > .side-queue { grid-area: panel; position: relative; z-index: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .triple .side-queue { grid-area: queue; border-radius: var(--app-radius-panel); background: var(--stage-surface); }
  /* A low landscape window, such as a tablet at 150 percent: smaller gaps and title. */
  .low { gap: 0 var(--app-space-2); }
  .low :global(.player-header h2) { font-size: var(--ui-font-normal); }
  /* A phone on its side: no cover, so the title, the timeline and every control fit the low window without scrolling; the title keeps one line. */
  /* The player starts at the top, beside the panel heading, instead of under it. */
  .split.short { grid-template-rows: auto auto auto minmax(0, 1fr); grid-template-areas: "dock head" "dock panel" "status panel" ". panel"; }
  .wide.short { height: max(160px, calc(var(--app-viewport-height, 100dvh) - var(--stage-top) - var(--app-safe-bottom, 0px) - var(--app-space-1))); }
  .short > :global(.recording-art) { display: none; }
  .short :global(.player-header h2) { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .short :global(.player-header.is-wide) { margin-block-end: var(--app-space-half); }

  /* Only the wide Player lifts the 1080 px page limit. */
  :global(main:has(.player:not([hidden]) .player-layout.wide)) { max-width: none; }
</style>
