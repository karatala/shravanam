<script lang="ts">
  import RecordingCover from "./RecordingCover.svelte";
  import SeekIcon from "./SeekIcon.svelte";
  import InlineSpinner from "./InlineSpinner.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { formatTime, type PlaybackState } from "./playback";

  let { height = $bindable(0), bannerSpace, russian, playback, cover, title, trackTitle, hasRecording, video, opening, status, canSeek, time, seekPending, queue, onseek, ontoggle, onopen, onqueue }: {
    height?: number; bannerSpace: number; russian: boolean; playback: PlaybackState; cover?: string; title?: string; trackTitle?: string; hasRecording: boolean; video?: boolean;
    /** Another recording opens now, so its time is not known yet. */
    opening: boolean; status: string; canSeek: boolean; time: number; seekPending: boolean;
    /** null: this host has no queue. */
    queue: { active: boolean; open: boolean } | null;
    onseek: (seconds: number) => void; ontoggle: () => void; onopen: () => void; onqueue: (event: MouseEvent) => void;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
</script>

<div aria-hidden="true" style:height={`${height + 6 + bannerSpace}px`}></div>
<div class="mini-backdrop" aria-hidden="true" style:height={`calc(${height + 12}px + max(0px, var(--app-safe-bottom)))`}></div>
<div data-ui-owner="MiniPlayer" class="mini-player" bind:clientHeight={height}>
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
</style>
