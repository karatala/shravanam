<script lang="ts">
  // The compact mini player (Settings, Appearance): the look before the panel of 2026-12-26 (commit 3c5597e), kept as a choice. A saved file shows the tray icon, because a check means only "listened".
  import RecordingCover from "./RecordingCover.svelte";
  import SeekIcon from "./SeekIcon.svelte";
  import InlineSpinner from "./InlineSpinner.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { formatTime, type PlaybackState } from "./playback";
  import type { DownloadAvailability } from "./offline-downloads";
  import type { Snippet } from "svelte";

  let { height = $bindable(0), bannerSpace, russian, playback, cover, title, trackTitle, hasRecording, video, opening, status, canSeek, time, seekPending, queue, availability = "unknown", tools, onseek, ontoggle, onopen, onqueue }: {
    height?: number; bannerSpace: number; russian: boolean; playback: PlaybackState; cover?: string; title?: string; trackTitle?: string; hasRecording: boolean; video?: boolean;
    /** Another recording opens now, so its time is not known yet. */
    opening: boolean; status: string; canSeek: boolean; time: number; seekPending: boolean;
    /** null: this host has no queue. */
    queue: { active: boolean; open: boolean } | null;
    /** The saved state of the recording, shown before the time in the wide mini player. */
    availability?: DownloadAvailability;
    /** Bookmark, A-B, speed, Repeat and Shuffle of the wide mini player. */
    tools?: Snippet;
    onseek: (seconds: number) => void; ontoggle: () => void; onopen: () => void; onqueue: (event: MouseEvent) => void;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let width = $state(0);
  /** A wide window (desktop) gets one row: transport, title with state and time over the progress, tools; the phone layout stays. */
  const wide = $derived(width >= 720);
  const saved = $derived(availability === "ready" ? { path: iconPaths.downloaded, label: text("Available offline", "Скачано") } : availability === "pending" ? { path: iconPaths.download, label: text("Download in progress", "Загрузка файла") } : availability === "none" ? { path: iconPaths.globe, label: text("Online source", "Онлайн-источник") } : undefined);
</script>

<div aria-hidden="true" style:height={`${height + 6 + bannerSpace}px`}></div>
<div class="mini-backdrop" aria-hidden="true" style:height={`calc(${height + 12}px + max(0px, var(--app-safe-bottom)))`}></div>
<div data-ui-owner="MiniPlayer" class="mini-player" class:is-wide={wide} bind:clientHeight={height} bind:clientWidth={width}>
  {#if wide}
  <div class="mini-transport">
    <UiButton label={text(`Back ${playback.backward} seconds`, `Назад ${playback.backward} секунд`)} disabled={!canSeek || opening} onclick={() => onseek(-playback.backward)} variant="icon" size={40}><SeekIcon seconds={playback.backward} /></UiButton>
    <UiButton tone="primary" shape="circle" size={44} iconSize={26} label={playback.paused ? text("Play", "Воспроизвести") : text("Pause", "Пауза")} disabled={!hasRecording || playback.loading && !playback.opening && !opening} onclick={ontoggle} variant="icon" path={iconPaths[playback.paused ? "play" : "pause"]} />
    <UiButton label={text(`Forward ${playback.forward} seconds`, `Вперёд ${playback.forward} секунд`)} disabled={!canSeek || opening} onclick={() => onseek(playback.forward)} variant="icon" size={40}><SeekIcon seconds={playback.forward} forward /></UiButton>
  </div>
  <div class="mini-body">
    <div class="mini-head">
      <UiButton class="mini-open" label={text("Open player", "Открыть плеер")} variant="text" filled={false} onclick={onopen}><span class="mini-line" {title}>{trackTitle}</span></UiButton>
      <span class="mini-state">{#if opening || playback.loading}<InlineSpinner label={status} />{:else if saved}<span role="img" aria-label={saved.label} title={saved.label}><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path d={saved.path} fill="currentColor" /></svg></span>{/if}</span>
      {#if opening}<small class="mini-position">{text("Opening…", "Открывается…")}</small>
      {:else}<small class="mini-position" class:seek-preview={seekPending} style:min-width={`${Math.max(4, formatTime(playback.duration).length)}ch`}>{formatTime(time)}</small>{/if}
    </div>
    <progress class="mini-progress" aria-label={text("Playback progress", "Прогресс воспроизведения")} aria-valuetext={`${formatTime(time)} / ${formatTime(playback.duration)}`} max={Math.max(playback.duration, 1)} value={opening || !(playback.duration > 0) ? 0 : Math.max(0, Math.min(time, playback.duration))}></progress>
  </div>
  {#if tools}<div class="mini-tools">{@render tools()}</div>{/if}
  {#if queue}<div class="mini-queue"><UiButton label={text("Playback queue", "Очередь воспроизведения")} path={iconPaths.playlist} variant="icon" iconSize={22} active={queue.active} aria-expanded={queue.open} onclick={onqueue} /></div>{/if}
  {:else}
  <div class="mini-artwork">
    <RecordingCover src={cover} {video} />
    <div class="mini-actions">
      <UiButton label={text(`Back ${playback.backward} seconds`, `Назад ${playback.backward} секунд`)} disabled={!canSeek || opening} onclick={() => onseek(-playback.backward)} variant="icon"><SeekIcon seconds={playback.backward} /></UiButton>
      <UiButton label={playback.paused ? text("Play", "Воспроизвести") : text("Pause", "Пауза")} disabled={!hasRecording || playback.loading && !playback.opening && !opening} onclick={ontoggle} variant="icon" path={iconPaths[playback.paused ? "play" : "pause"]} />
    </div>
  </div>
  <div class="mini-info">
    <UiButton label={text("Open player", "Открыть плеер")} variant="text" filled={false} onclick={onopen}>
      <span class="mini-title" {title}>{#if opening || playback.loading}<InlineSpinner label={status} />{/if} {trackTitle}</span>
    </UiButton>
  </div>
  {#if queue}<div class="mini-queue"><UiButton label={text("Playback queue", "Очередь воспроизведения")} path={iconPaths.playlist} variant="icon" iconSize={22} active={queue.active} aria-expanded={queue.open} onclick={onqueue} /></div>{/if}
  <div class="mini-timeline">
    {#if opening}<small class="mini-position">{text("Opening…", "Открывается…")}</small>
    {:else}<small class="mini-position" class:seek-preview={seekPending}>{formatTime(time)}</small>{/if}
    {#if !opening && playback.duration > 0}
      <progress class="mini-progress" aria-label={text("Playback progress", "Прогресс воспроизведения")} aria-valuetext={`${formatTime(time)} / ${formatTime(playback.duration)}`} max={playback.duration} value={Math.max(0, Math.min(time, playback.duration))}></progress>
      <small class="mini-duration">{formatTime(playback.duration)}</small>
    {/if}
  </div>
  {/if}
</div>

<style>
  .mini-info > :global(.ui-button) { display: grid; width: 100%; justify-items: start; height: auto; gap: 0; padding: 0; white-space: normal; text-align: start; }
  /* Page content scrolls under the floating mini player; this canvas strip keeps it from showing beside the player. */
  .mini-backdrop { position: fixed; z-index: 22; inset-inline: 0; bottom: 0; background: var(--karatala-color-background); pointer-events: none; }
  /* The mini player is a dock: full width, down to the bottom edge (its padding covers the safe area), with a shadow only above it. */
  .mini-player { position: fixed; z-index: 24; bottom: 0; inset-inline: 0; display: grid; grid-template-columns: clamp(52px, 20%, 72px) minmax(0, 1fr) auto; align-items: center; gap: 4px 6px; padding: 6px max(var(--app-page-inset), var(--app-safe-right)) max(6px, var(--app-safe-bottom)) max(var(--app-page-inset), var(--app-safe-left)); background: var(--karatala-color-background); box-shadow: 0 -2px 12px var(--app-shadow-soft); }
  .mini-artwork { position: relative; min-width: 0; }
  .mini-artwork :global(.recording-cover) { width: 100%; }
  /* Without a cover image the buttons stand on a plain surface, not over the media icon. */
  .mini-artwork :global(.recording-cover svg) { display: none; }
  /* The cover buttons are white at full strength, not the muted icon of other ghost buttons. */
  .mini-actions :global(.ui-button.ui-button.is-icon svg) { opacity: 1; }
  .mini-actions { --karatala-color-text: var(--app-on-cover); --karatala-color-muted: var(--app-on-cover); --karatala-color-focus: var(--app-on-cover); --karatala-color-on-neutral: var(--app-on-cover); background: linear-gradient(transparent, var(--app-cover-shade)); position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 0; filter: drop-shadow(0 1px 2px var(--app-cover-shadow)); }
  .mini-info { min-width: 0; }
  .mini-queue { display: flex; }
  .mini-title { display: block; overflow-wrap: anywhere; font-size: var(--ui-font-small); line-height: 1.3; }
  .mini-position.seek-preview { color: var(--karatala-color-focus); }
  .mini-timeline { grid-column: 1 / -1; display: flex; align-items: center; gap: 6px; min-width: 0; }
  .mini-position, .mini-duration { flex: none; color: var(--karatala-color-text); font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .mini-duration { color: var(--karatala-color-muted); }
  .mini-progress { flex: 1; display: block; min-width: 0; height: 5px; appearance: none; border: 0; border-radius: 3px; overflow: hidden; background: var(--karatala-color-neutral); accent-color: var(--karatala-color-accent); }
  .mini-progress::-webkit-progress-bar { background: var(--karatala-color-neutral); }
  .mini-progress::-webkit-progress-value { background: var(--karatala-color-accent); }
  .mini-progress::-moz-progress-bar { background: var(--karatala-color-accent); }
  /* Wide mini player: the transport is centered in height, the time stands at the right end of the title row, over the end of the progress bar. */
  .mini-player.is-wide { grid-template-columns: auto minmax(0, 1fr) auto auto; gap: 16px; padding-block: 6px max(6px, var(--app-safe-bottom)); }
  .mini-transport, .mini-tools { display: flex; align-items: center; gap: 2px; }
  .mini-body { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .mini-body .mini-progress { flex: none; width: 100%; }
  .mini-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .mini-head > :global(.mini-open) { flex: 1 1 auto; min-width: 0; height: auto; padding: 0; justify-content: flex-start; }
  .mini-line { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--karatala-color-text); }
  .mini-state { display: flex; align-items: center; flex: none; color: var(--karatala-color-accent); }
  .mini-head .mini-position { text-align: end; }
</style>
