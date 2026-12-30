<script lang="ts">
  import UiPositionSlider from "@karatala/ui-rachana/UiPositionSlider.svelte";
  import type { SleepTimelineMarker } from "./sleep";
  import { formatPreciseTime } from "./playback";
  import type { AbLoop } from "./playback-modes";
  import type { SavedShare } from "./recording-transfer";
  import { stripCells, stripLayers, type StripKind } from "./timeline-strip";
  import { timelineMarkerColors } from "./timeline-colors";
  import type { timelineSeekMarkers } from "./timeline-marker-presentation";

  /**
   * Slider 3 of the Player (owner choice of 2026-12-29): one strip of 60 equal cells with colored lower parts by marker kind, chapter gaps, the A-B segment under it, return points on its upper edge and a white playhead. A transparent position slider over it takes the press and opens the precision overlay.
   * The Player timeline and the mini player use this one component (owner request of 2026-12-29); compact is the thin strip of the compact Player and of the mini player.
   */
  let { duration, time, marks, chapters, shown, saved = [], abLoop = null, returnPoints = [], compact = false, label, disabled, seekMarkers, russian, onseek }: {
    duration: number; time: number;
    /** All markers of the recording (sleep timer marks, bookmarks, saved A-B segments) and the chapter starts. */
    marks: readonly SleepTimelineMarker[]; chapters: readonly { id: string; time: number }[];
    /** The kinds that the marker filter shows; the others paint nothing. */
    shown: readonly StripKind[];
    /** The parts of the recording that the device already has; ahead of the current place their cells are lighter. */
    saved?: readonly SavedShare[];
    abLoop?: AbLoop | null; returnPoints?: readonly number[]; compact?: boolean; label: string; disabled: boolean;
    seekMarkers: ReturnType<typeof timelineSeekMarkers>; russian: boolean; onseek: (time: number) => void;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const cells = $derived(stripCells(60, duration, time, marks, chapters, shown, saved));
  /**
   * A press or a drag that ends on the strip within 8 px of a bookmark goes exactly to the bookmark (owner choice of 2026-12-29). A release on the precision rulers and the keyboard steps never snap.
   */
  let seekWidth = $state(0), seekByPointer = false, seekElement = $state<HTMLElement>();
  function snapToBookmark(value: number) {
    if (!(seekWidth > 0) || !(duration > 0) || !shown.includes("bookmark")) return value;
    const reach = 8 / seekWidth * duration;
    const nearest = marks.filter(mark => mark.kind === "bookmark").reduce<SleepTimelineMarker | null>((best, mark) => Math.abs(mark.time - value) <= reach && (!best || Math.abs(mark.time - value) < Math.abs(best.time - value)) ? mark : best, null);
    return nearest ? nearest.time : value;
  }
</script>

<!-- A release outside the strip (on the precision rulers) keeps its exact place: only a release on the strip snaps. -->
<svelte:window onpointerupcapture={event => { if (!seekElement?.contains(event.target as Node)) seekByPointer = false; }} />
<div data-ui-owner="TimelineStrip" class="seek" class:compact bind:this={seekElement} bind:clientWidth={seekWidth} onpointerdowncapture={() => { seekByPointer = true; }} onkeydowncapture={() => { seekByPointer = false; }}>
  {#if duration > 0}<div class="strip" aria-hidden="true" style:--bar-at={Math.max(0, Math.min(time, duration)) / duration}>
    <!-- The colored lower parts are drawn from high to low (chapter, bookmark, the most important small kind), each with the rounded top of the cell. -->
    {#each cells as cell (cell.start)}{@const layers = stripLayers(cell)}<span class="cell" class:saved={cell.saved} class:passed={cell.passed}>{#if layers.chapter}<span class="mark high" style:background={timelineMarkerColors.chapter}></span>{/if}{#if layers.bookmark}<span class="mark mid" style:background={timelineMarkerColors.bookmark}></span>{/if}{#if layers.small}<span class="mark low" style:background={timelineMarkerColors[layers.small]}></span>{/if}</span>{/each}
    {#each chapters as tick (tick.id)}{#if tick.time > 0 && tick.time < duration}<span class="strip-gap" style:--gap-at={tick.time / duration}></span>{/if}{/each}
    {#if abLoop}<span class="strip-ab" style:left={`${abLoop.start / duration * 100}%`} style:width={`${((abLoop.end ?? abLoop.start) - abLoop.start) / duration * 100}%`}></span>{/if}
    {#each returnPoints.filter(point => point <= duration) as point, idx (point)}<span class="strip-return" class:latest={idx === 0} style:left={`${point / duration * 100}%`}></span>{/each}
    <span class="strip-head"></span>
  </div>{/if}
  <UiPositionSlider {label} min={0} max={duration || 1} step={0.1} disabled={!duration || disabled} value={duration > 0 ? Math.min(time, duration) : 0}
    precision={{presentation: "overlay", openOnPress: true, coarseLabel: text("Full recording", "Вся запись"), label: text("Precise position", "Точная позиция"), formatValue: formatPreciseTime, span: 30, cancelLabel: text("Cancel seek", "Отменить переход"), rulerUnits: "seconds", markers: seekMarkers}}
    oncommit={value => { const pointer = seekByPointer; seekByPointer = false; onseek(pointer ? snapToBookmark(value) : value); }} />
</div>

<style>
  /* Sizes at 393 px: a 20 px strip of 60 cells with 1 px gaps and a 3x24 playhead; compact: a 10 px strip and a 3x16 playhead. A colored lower part is 16 (chapter), 11 (bookmark) or 6 px (other kinds) high; compact 9, 6 and 3. The press area of the slider is 32 px high. */
  .seek { --strip: 20px; --head: 24px; --mark-low: 6px; --mark-mid: 11px; --mark-high: 16px; position: relative; height: var(--head); }
  .seek.compact { --strip: 10px; --head: 16px; --mark-low: 3px; --mark-mid: 6px; --mark-high: 9px; }
  .seek :global(.position-control) { position: absolute; inset-inline: 0; top: calc(50% - 16px); z-index: 1; height: 32px; --position-thumb-size: 2px; }
  .seek :global(.position-slider) { height: 32px; }
  .seek :global(.position-slider::-webkit-slider-runnable-track) { background: transparent; }
  .seek :global(.position-slider::-moz-range-track) { background: transparent; }
  .seek :global(.position-slider::-webkit-slider-thumb) { opacity: 0; }
  .seek :global(.position-slider::-moz-range-thumb) { opacity: 0; }
  .strip { position: absolute; inset-inline: 0; top: calc(50% - var(--strip) / 2); display: flex; gap: 1px; height: var(--strip); pointer-events: none; }
  .cell { position: relative; flex: 1; min-width: 0; border-radius: 1.5px; background: color-mix(in srgb-linear, var(--app-timeline-ahead-ink) var(--app-timeline-ahead-share), var(--strip-surface, var(--karatala-color-background))); }
  .cell.saved { background: color-mix(in srgb-linear, var(--app-timeline-ahead-ink) var(--app-timeline-saved-share), var(--strip-surface, var(--karatala-color-background))); }
  .cell.passed { background: color-mix(in srgb, var(--karatala-color-accent) 57%, var(--strip-surface, var(--karatala-color-background))); }
  /* The top of a colored part is rounded like the cell (owner note of 2026-12-29). */
  .mark { position: absolute; inset-inline: 0; bottom: 0; border-radius: 1.5px; }
  .mark.high { height: var(--mark-high); }
  .mark.mid { height: var(--mark-mid); }
  .mark.low { height: var(--mark-low); }
  .strip-gap { position: absolute; inset-block: 0; left: calc(var(--gap-at) * 100%); width: 2px; margin-left: -1px; background: var(--strip-surface, var(--karatala-color-background)); }
  /* 1 px under the strip, so it does not merge with the colored lower parts of the cells. */
  .strip-ab { position: absolute; bottom: -3px; height: 2px; min-width: 2px; background: var(--app-marker-ab); }
  .strip-ab::before, .strip-ab::after { content: ""; position: absolute; bottom: 0; width: 2px; height: 8px; background: var(--app-marker-ab); }
  .strip-ab::before { left: 0; }
  .strip-ab::after { right: 0; }
  .compact .strip-ab::before, .compact .strip-ab::after { height: 4px; }
  /* Return points after a seek: short ticks on the upper edge, so they need no row of their own. */
  .strip-return { position: absolute; top: 0; width: 2px; height: 4px; margin-left: -1px; background: var(--app-marker-return-point); opacity: .7; }
  .strip-return.latest { height: 8px; opacity: 1; }
  .compact .strip-return.latest { height: 4px; }
  /* White with a thin dark edge, so it stays visible on every cell color. */
  .strip-head { position: absolute; left: calc(var(--bar-at) * 100%); top: calc(50% - var(--head) / 2); width: 3px; height: var(--head); margin-left: -1.5px; border-radius: 1.5px; background: #ffffff; box-shadow: 0 0 0 1px rgb(0 0 0 / 70%); }
</style>
