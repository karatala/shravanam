<script lang="ts">
  import SeekIcon from "./SeekIcon.svelte";
  import InlineSpinner from "./InlineSpinner.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { formatTime, type PlaybackState } from "./playback";
  import type { Snippet } from "svelte";
  import TimelineStrip from "./TimelineStrip.svelte";
  import type { SavedShare } from "./recording-transfer";
  import type { SleepTimelineMarker } from "./sleep";
  import type { StripKind } from "./timeline-strip";
  import { timelineSeekMarkers } from "./timeline-marker-presentation";

  let { height = $bindable(0), width = $bindable(0), russian, playback, title, trackTitle, hasRecording, opening, status, canSeek, time, seekPending, left, right, marks = [], chapters = [], saved = [], shown, onseek, onseekto, ontoggle, onopen }: {
    height?: number; width?: number; russian: boolean; playback: PlaybackState; title?: string; trackTitle?: string; hasRecording: boolean;
    /** Another recording opens now, so its time is not known yet. */
    opening: boolean; status: string; canSeek: boolean; time: number; seekPending: boolean;
    /** The side buttons of the Player (Settings, View, "Player buttons", "Beside Play"): the first half at the left of Back, Play and Forward, the rest at the right. */
    left?: Snippet; right?: Snippet;
    /** The markers and chapters of the strip and the kinds that the Player marker filter shows: the mini player uses the same compact strip as the Player (owner request of 2026-12-29). */
    marks?: readonly SleepTimelineMarker[]; chapters?: readonly { id: string; time: number; title: string }[]; shown: readonly StripKind[];
    /** The parts of the recording that the device already has. */
    saved?: readonly SavedShare[];
    /** Seeks to a position of the recording; the strip uses it. */
    onseekto: (seconds: number) => void;
    onseek: (seconds: number) => void; ontoggle: () => void; onopen: () => void;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  /** A wide panel keeps one row: left buttons, transport, title and scale, right buttons. A narrower one puts the title and scale above the row of the Player (owner choice of 2026-12-27). */
  const oneRow = $derived(width >= 720);
  const duration = $derived(opening ? 0 : playback.duration);
  const seekMarkers = $derived(timelineSeekMarkers([...chapters.map(chapter => ({ id: chapter.id, kind: "chapter" as const, time: chapter.time, label: chapter.title })), ...marks.filter(mark => shown.includes(mark.kind === "signal" ? "sleep" : mark.kind))], duration, russian));
</script>

<div class="mini-backdrop" aria-hidden="true" style:height={`calc(${height + 12}px + max(0px, var(--app-safe-bottom)))`}></div>
<div data-ui-owner="MiniPlayer" data-bottom-stack class="mini-player is-wide" class:in-rows={!oneRow} class:narrow={width > 0 && width < 292} bind:clientHeight={height} bind:clientWidth={width}>
  <div class="mini-side start">{@render left?.()}</div>
  <div class="mini-transport">
    <UiButton class="mini-step" label={text(`Back ${playback.backward} seconds`, `Назад ${playback.backward} секунд`)} disabled={!canSeek || opening} onclick={() => onseek(-playback.backward)} variant="icon" filled={false} size="large"><SeekIcon seconds={playback.backward} size={28} /></UiButton>
    <UiButton tone="primary" shape="circle" size={32} iconSize={20} label={playback.paused ? text("Play", "Воспроизвести") : text("Pause", "Пауза")} disabled={!hasRecording || playback.loading && !playback.opening && !opening} onclick={ontoggle} variant="icon" path={iconPaths[playback.paused ? "play" : "pause"]} />
    <UiButton class="mini-step" label={text(`Forward ${playback.forward} seconds`, `Вперёд ${playback.forward} секунд`)} disabled={!canSeek || opening} onclick={() => onseek(playback.forward)} variant="icon" filled={false} size="large"><SeekIcon seconds={playback.forward} forward size={28} /></UiButton>
  </div>
  <div class="mini-body">
    <div class="mini-head">
      <UiButton class="mini-open" label={text("Open player", "Открыть плеер")} variant="text" filled={false} onclick={onopen}><span class="mini-line" {title}>{trackTitle}</span></UiButton>
      <!-- No file state icon beside the time (owner, 2026-12-27): only the loading spinner while a recording opens. -->
      {#if opening || playback.loading}<span class="mini-state"><InlineSpinner label={status} /></span>{/if}
      {#if opening}<small class="mini-position">{text("Opening…", "Открывается…")}</small>
      {:else}<small class="mini-position" class:seek-preview={seekPending} style:min-width={`${Math.max(4, formatTime(playback.duration).length)}ch`}>{formatTime(time)}</small>{/if}
    </div>
    <!-- The compact strip of the Player, with the same press, precision overlay and bookmark snapping. -->
    <div class="mini-strip"><TimelineStrip {duration} {time} {marks} {chapters} {shown} {saved} abLoop={playback.abLoop} compact label={text("Playback position", "Позиция воспроизведения")} disabled={!canSeek} {seekMarkers} {russian} onseek={onseekto} /></div>
  </div>
  <div class="mini-side end">{@render right?.()}</div>
</div>

<style>
  /* Page content scrolls under the floating mini player; this canvas strip keeps it from showing beside the player. */
  .mini-backdrop { position: fixed; z-index: 22; inset-inline: 0; bottom: 0; background: var(--karatala-color-background); pointer-events: none; }
  /* The mini player is a dock: full width, down to the bottom edge (its padding covers the safe area), with a shadow only above it. */
  .mini-player { position: fixed; z-index: 24; bottom: 0; inset-inline: 0; display: grid; grid-template-columns: clamp(52px, 20%, 72px) minmax(0, 1fr) auto; align-items: center; gap: var(--app-space-1) var(--app-space-2); padding: var(--app-space-2) max(var(--app-page-inset), var(--app-safe-right)) max(var(--app-space-2), var(--app-safe-bottom)) max(var(--app-page-inset), var(--app-safe-left)); background: var(--karatala-color-background); box-shadow: 0 -2px 12px var(--app-shadow-soft); }
  .mini-position.seek-preview { color: var(--karatala-color-focus); }
  .mini-position { flex: none; color: var(--karatala-color-text); font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; white-space: nowrap; }
  /* Wide mini player (mockup Zh, 2026-12-26): a rounded panel with a calm surface on the page margins (the same left and right edges as the page content); transport, title with pins and scale, and tools on one horizontal axis. Mockup sizes are multiplied by --app-mockup-scale, so the panel matches the 12 px scale of the application. */
  .mini-player.is-wide { --m: var(--app-mockup-scale); --mini-panel: color-mix(in srgb, var(--karatala-color-surface) 75%, var(--karatala-color-background));
    inset-inline: max(var(--app-page-inset), var(--app-safe-left), calc((100% - 1080px) / 2 + var(--app-page-inset))) max(var(--app-page-inset), var(--app-safe-right), calc((100% - 1080px) / 2 + var(--app-page-inset)));
    bottom: max(8px, var(--app-safe-bottom)); grid-template-columns: auto auto minmax(0, 1fr) auto; grid-template-areas: "start transport body end"; gap: var(--app-space-3); padding: var(--app-space-2) var(--app-space-3); border-radius: var(--app-radius-panel); background: var(--mini-panel); }
  .mini-side { grid-area: start; display: flex; align-items: center; gap: var(--app-space-half); min-width: 0; }
  .mini-side.end { grid-area: end; justify-content: flex-end; }
  .mini-side :global(.play-modes) { gap: var(--app-space-half); }
  .mini-transport { grid-area: transport; display: flex; align-items: center; gap: var(--app-space-half); }
  .mini-transport :global(.mini-step) { padding: 0; color: var(--karatala-color-text); }
  .mini-transport :global(.mini-step svg) { opacity: 1 !important; }
  .mini-body { grid-area: body; display: flex; flex-direction: column; min-width: 0; }
  .mini-head { display: flex; align-items: center; gap: var(--app-space-2); min-width: 0; }
  .mini-head > :global(.mini-open) { flex: 1 1 auto; min-width: 0; height: auto; padding: 0; justify-content: flex-start; }
  .mini-line { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--ui-font-normal); font-weight: 600; line-height: 1.35; color: var(--karatala-color-text); }
  .mini-state { display: grid; place-items: center; flex: none; width: var(--karatala-icon-medium); height: var(--karatala-icon-medium); color: var(--karatala-color-focus); }
  .mini-head .mini-position { flex: none; min-width: calc(44px * var(--m)); text-align: end; font-size: var(--ui-font-normal); color: var(--karatala-color-text); }
  /* The chapter gaps of the strip have the panel color. */
  .mini-strip { --strip-surface: var(--mini-panel); padding-block: 2px; }
  /* Flat buttons without group surfaces (owner request of 2026-12-29): no surface at rest and icons at full brightness. A button that is on keeps the accent fill of the shared toggle rule. */
  .mini-side :global(.ui-button.is-icon:not([aria-pressed="true"])) { background: transparent; box-shadow: none; color: var(--karatala-color-text); }
  .mini-side :global(.ui-button.is-icon svg) { opacity: 1; }
  .mini-side :global(.speed-control .ui-button) { width: 48px !important; min-width: 48px !important; max-width: none !important; height: var(--karatala-control-large) !important; min-height: var(--karatala-control-large) !important; padding: 0; background: transparent !important; box-shadow: none; color: var(--karatala-color-text) !important; }
  .mini-side :global(.speed-control :is(.ui-button, .ui-wheel-strip, .ui-wheel-entry)) { font-size: var(--ui-font-normal) !important; font-weight: 600 !important; }
  /* A phone or a narrow window: the title, time and scale on top, then the row of the Player with Back, Play and Forward exactly in the middle. */
  .mini-player.is-wide.in-rows { grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); grid-template-areas: "body body body" "start transport end"; gap: 0 var(--app-space-1); padding: var(--app-space-2); }
  /* The speed has no surface here, so it glows as the icons beside it. */
  .mini-side :global(.speed-control .ui-button:not(:disabled):hover:where([data-ui-hover="true"] *)) { filter: drop-shadow(0 0 4px color-mix(in srgb, currentColor 80%, transparent)); }
  /* A phone at the 150 percent scale: a narrower speed button leaves room for the button beside it. */
  .mini-player.is-wide.in-rows.narrow .mini-side :global(.speed-control .ui-button) { width: 32px !important; min-width: 32px !important; }
  .mini-player.is-wide.in-rows.narrow .mini-side :global(.speed-control :is(.ui-button, .ui-wheel-strip, .ui-wheel-entry)) { font-size: var(--ui-font-small) !important; }
</style>
