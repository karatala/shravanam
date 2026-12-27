<script lang="ts">
  // The compact mini player (Settings, View, "Mini player"; owner choice of 2026-12-27): Play, the title with the time, up to two buttons of the mini set at the right and a thin progress bar at the bottom. A saved file shows the tray icon, because a check means only "listened".
  import InlineSpinner from "./InlineSpinner.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { formatTime, type PlaybackState } from "./playback";
  import type { DownloadAvailability } from "./offline-downloads";
  import type { Snippet } from "svelte";

  let { height = $bindable(0), bannerSpace, russian, playback, title, trackTitle, hasRecording, opening, status, time, seekPending, availability = "unknown", buttons, ontoggle, onopen }: {
    height?: number; bannerSpace: number; russian: boolean; playback: PlaybackState; title?: string; trackTitle?: string; hasRecording: boolean;
    /** Another recording opens now, so its time is not known yet. */
    opening: boolean; status: string; time: number; seekPending: boolean;
    /** The saved state of the recording, shown before the time. */
    availability?: DownloadAvailability;
    /** At most two buttons of the mini set (the last two). */
    buttons?: Snippet;
    ontoggle: () => void; onopen: () => void;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const saved = $derived(availability === "ready" ? { path: iconPaths.downloaded, label: text("Available offline", "Скачано") } : availability === "pending" ? { path: iconPaths.download, label: text("Download in progress", "Загрузка файла") } : undefined);
  const percent = $derived(opening || !(playback.duration > 0) ? 0 : Math.max(0, Math.min(100, time / playback.duration * 100)));
</script>

<div aria-hidden="true" style:height={`${height + 6 + bannerSpace}px`}></div>
<div class="mini-backdrop" aria-hidden="true" style:height={`calc(${height + 12}px + max(0px, var(--app-safe-bottom)))`}></div>
<div data-ui-owner="MiniPlayer" class="mini-player" bind:clientHeight={height}>
  <UiButton class="mini-play" tone="primary" shape="circle" size={32} iconSize={20} label={playback.paused ? text("Play", "Воспроизвести") : text("Pause", "Пауза")} disabled={!hasRecording || playback.loading && !playback.opening && !opening} onclick={ontoggle} variant="icon" path={iconPaths[playback.paused ? "play" : "pause"]} />
  <UiButton class="mini-open" label={text("Open player", "Открыть плеер")} variant="text" filled={false} onclick={onopen}>
    <span class="mini-text">
      <span class="mini-line" {title}>{trackTitle}</span>
      <span class="mini-meta">{#if opening || playback.loading}<InlineSpinner label={status} />{:else if saved}<span class="mini-state" role="img" aria-label={saved.label} title={saved.label}><svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14"><path d={saved.path} fill="currentColor" /></svg></span>{/if}
        {#if opening}{text("Opening…", "Открывается…")}{:else}<span class:seek-preview={seekPending}>{formatTime(time)}</span>{#if playback.duration > 0} / {formatTime(playback.duration)}{/if}{/if}</span>
    </span>
  </UiButton>
  <div class="mini-buttons">{@render buttons?.()}</div>
  <span class="mini-progress" aria-hidden="true"><span style:width={`${percent}%`}></span></span>
</div>

<style>
  /* Page content scrolls under the floating mini player; this canvas strip keeps it from showing beside the player. */
  .mini-backdrop { position: fixed; z-index: 22; inset-inline: 0; bottom: 0; background: var(--karatala-color-background); pointer-events: none; }
  .mini-player { --mini-panel: color-mix(in srgb, var(--karatala-color-surface) 75%, var(--karatala-color-background)); position: fixed; z-index: 24; bottom: max(8px, var(--app-safe-bottom)); inset-inline: max(var(--app-page-inset), var(--app-safe-left), calc((100% - 1080px) / 2 + var(--app-page-inset))) max(var(--app-page-inset), var(--app-safe-right), calc((100% - 1080px) / 2 + var(--app-page-inset))); display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--app-space-2); padding: var(--app-space-2) var(--app-space-2) var(--app-space-2); overflow: hidden; border-radius: var(--app-radius-panel); background: var(--mini-panel); }
  .mini-player > :global(.mini-open) { display: block; min-width: 0; height: auto; padding: 0; text-align: start; }
  .mini-text { display: flex; flex-direction: column; min-width: 0; }
  .mini-line { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--karatala-color-text); }
  .mini-meta { display: flex; align-items: center; gap: var(--app-space-1); color: var(--karatala-color-muted); font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .mini-meta .seek-preview { color: var(--karatala-color-focus); }
  .mini-state { display: inline-grid; color: var(--karatala-color-accent); }
  .mini-buttons { display: flex; align-items: center; gap: var(--app-space-half); }
  .mini-buttons :global(.play-modes) { gap: var(--app-space-half); }
  .mini-buttons :global(.ui-button.is-icon) { border-radius: var(--app-radius-control); background: transparent; box-shadow: none; color: var(--karatala-color-text); }
  .mini-buttons :global(.ui-button.is-icon svg) { opacity: 1; }
  .mini-buttons :global(.ui-button.is-icon.is-active) { background: color-mix(in srgb, var(--karatala-color-accent) 57%, var(--karatala-color-background)); color: var(--app-on-cover); }
  .mini-buttons :global(.speed-control .ui-button) { width: 48px !important; min-width: 48px !important; height: var(--karatala-control-large) !important; min-height: var(--karatala-control-large) !important; background: transparent !important; box-shadow: none; color: var(--karatala-color-text) !important; font-weight: 600; }
  /* The thin progress bar along the bottom edge of the panel. */
  .mini-progress { position: absolute; inset-inline: 0; bottom: 0; height: 3px; background: color-mix(in srgb, var(--karatala-color-neutral) 93%, var(--karatala-color-background)); }
  .mini-progress > span { display: block; height: 100%; background: var(--karatala-color-accent); }
</style>
