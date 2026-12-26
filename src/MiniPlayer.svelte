<script lang="ts">
  import TransferIcon from "./TransferIcon.svelte";
  import type { RecordingTransfer } from "./recording-transfer";
  import RecordingCover from "./RecordingCover.svelte";
  import SeekIcon from "./SeekIcon.svelte";
  import InlineSpinner from "./InlineSpinner.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { formatTime, type PlaybackState } from "./playback";
  import type { DownloadAvailability } from "./offline-downloads";
  import type { Snippet } from "svelte";

  let { height = $bindable(0), bannerSpace, russian, playback, cover, title, trackTitle, hasRecording, video, opening, status, canSeek, time, seekPending, queue, availability = "unknown", transfer, tools, marks = [], chapters = [], onseek, onseekto, ontoggle, onopen, onqueue }: {
    height?: number; bannerSpace: number; russian: boolean; playback: PlaybackState; cover?: string; title?: string; trackTitle?: string; hasRecording: boolean; video?: boolean;
    /** Another recording opens now, so its time is not known yet. */
    opening: boolean; status: string; canSeek: boolean; time: number; seekPending: boolean;
    /** null: this host has no queue. */
    queue: { active: boolean; open: boolean } | null;
    /** The saved state of the recording, shown before the time in the wide mini player. */
    availability?: DownloadAvailability;
    /** Download or cache state of the web address of the recording, when known. It wins over availability, so the mini player shows the same file icon as the cards. */
    transfer?: RecordingTransfer;
    /** Bookmark, A-B, speed, Repeat and Shuffle of the wide mini player. */
    tools?: Snippet;
    /** Bookmark times and chapter starts (seconds) of the wide mini player scale. */
    marks?: readonly { time: number; label: string }[]; chapters?: readonly number[];
    /** Seeks to a position of the recording; the wide mini player scale and its bookmarks use it. */
    onseekto?: (seconds: number) => void;
    onseek: (seconds: number) => void; ontoggle: () => void; onopen: () => void; onqueue: (event: MouseEvent) => void;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let width = $state(0);
  /** A wide window (desktop) gets one row: transport, title with state and time over the progress, tools; the phone layout stays. */
  const wide = $derived(width >= 720);
  const percent = (seconds: number) => `${Math.max(0, Math.min(100, seconds / Math.max(playback.duration, 1) * 100))}%`;
  const scaleReady = $derived(!opening && playback.duration > 0);
  const shownTime = $derived(scaleReady ? Math.max(0, Math.min(time, playback.duration)) : 0);
  /** The shared file icon: downloaded is an arrow into a tray, never a check (a check means only "listened"). */
  const saved = $derived<RecordingTransfer | undefined>(transfer && transfer.state !== "online" ? transfer : availability === "ready" ? { state: "saved" } : availability === "pending" ? { state: "downloading" } : availability === "none" ? { state: "online" } : undefined);
</script>

<div aria-hidden="true" style:height={`${height + 6 + bannerSpace}px`}></div>
<div class="mini-backdrop" aria-hidden="true" style:height={`calc(${height + 12}px + max(0px, var(--app-safe-bottom)))`}></div>
<div data-ui-owner="MiniPlayer" class="mini-player" class:is-wide={wide} bind:clientHeight={height} bind:clientWidth={width}>
  {#if wide}
  <div class="mini-transport">
    <UiButton class="mini-step" label={text(`Back ${playback.backward} seconds`, `Назад ${playback.backward} секунд`)} disabled={!canSeek || opening} onclick={() => onseek(-playback.backward)} variant="icon" filled={false} size={56} width={48}><SeekIcon seconds={playback.backward} size={34} /></UiButton>
    <UiButton tone="primary" shape="circle" size={52} iconSize={26} label={playback.paused ? text("Play", "Воспроизвести") : text("Pause", "Пауза")} disabled={!hasRecording || playback.loading && !playback.opening && !opening} onclick={ontoggle} variant="icon" path={iconPaths[playback.paused ? "play" : "pause"]} />
    <UiButton class="mini-step" label={text(`Forward ${playback.forward} seconds`, `Вперёд ${playback.forward} секунд`)} disabled={!canSeek || opening} onclick={() => onseek(playback.forward)} variant="icon" filled={false} size={56} width={48}><SeekIcon seconds={playback.forward} forward size={34} /></UiButton>
  </div>
  <div class="mini-body">
    <div class="mini-head">
      <UiButton class="mini-open" label={text("Open player", "Открыть плеер")} variant="text" filled={false} onclick={onopen}><span class="mini-line" {title}>{trackTitle}</span></UiButton>
      <span class="mini-state">{#if opening || playback.loading}<InlineSpinner label={status} />{:else if saved}<TransferIcon transfer={saved} {russian} />{/if}</span>
      {#if opening}<small class="mini-position">{text("Opening…", "Открывается…")}</small>
      {:else}<small class="mini-position" class:seek-preview={seekPending} style:min-width={`${Math.max(4, formatTime(playback.duration).length)}ch`}>{formatTime(time)}</small>{/if}
    </div>
    <!-- Bookmark pins over the scale; a pin goes to its bookmark. -->
    <div class="mini-pins">{#if scaleReady}{#each marks as mark}<button type="button" class="mini-pin" style:left={percent(mark.time)} aria-label={`${text("Bookmark", "Закладка")} · ${mark.label || formatTime(mark.time)}`} data-ui-tooltip={mark.label || formatTime(mark.time)} disabled={!canSeek || !onseekto} onclick={() => onseekto?.(mark.time)}><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16"><path d={iconPaths.bookmark} fill="currentColor" /></svg></button>{/each}{/if}</div>
    <div class="mini-scale">
      <span class="mini-track"></span><span class="mini-fill" style:width={percent(shownTime)}></span>
      {#if scaleReady}{#each chapters as start}{#if start > 0 && start < playback.duration}<span class="mini-tick" style:left={percent(start)}></span>{/if}{/each}<span class="mini-knob" style:left={percent(shownTime)}></span>{/if}
      <input type="range" class="mini-range" aria-label={text("Playback position", "Позиция воспроизведения")} aria-valuetext={`${formatTime(shownTime)} / ${formatTime(playback.duration)}`} min="0" max={Math.max(playback.duration, 1)} step="1" value={shownTime} disabled={!scaleReady || !canSeek || !onseekto} onchange={event => onseekto?.(Number(event.currentTarget.value))} />
    </div>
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
  /* Wide mini player (mockup Zh, 2026-12-26): a rounded panel with a calm surface on the page margins (the same left and right edges as the page content); transport, title with pins and scale, and tools on one horizontal axis. Mockup sizes are multiplied by --app-mockup-scale, so the panel matches the 12 px scale of the application. */
  .mini-player.is-wide { --m: var(--app-mockup-scale); --mini-panel: color-mix(in srgb, var(--karatala-color-surface) 75%, var(--karatala-color-background)); --mini-active: color-mix(in srgb, var(--karatala-color-accent) 57%, var(--karatala-color-background));
    inset-inline: max(var(--app-page-inset), var(--app-safe-left), calc((100% - 1080px) / 2 + var(--app-page-inset))) max(var(--app-page-inset), var(--app-safe-right), calc((100% - 1080px) / 2 + var(--app-page-inset)));
    bottom: max(8px, var(--app-safe-bottom)); grid-template-columns: auto minmax(0, 1fr) auto auto; gap: calc(24px * var(--m)); padding: calc(8px * var(--m)) calc(16px * var(--m)); border-radius: 12px; background: var(--mini-panel); }
  .mini-transport { display: flex; align-items: center; gap: calc(4px * var(--m)); }
  .mini-transport :global(.mini-step) { width: calc(48px * var(--m)) !important; min-width: calc(48px * var(--m)) !important; max-width: none !important; height: calc(56px * var(--m)) !important; min-height: calc(56px * var(--m)) !important; color: var(--karatala-color-text); }
  .mini-transport :global(.mini-step svg) { width: calc(34px * var(--m)); height: calc(34px * var(--m)); opacity: 1 !important; }
  .mini-transport :global(.ui-button.is-primary) { width: calc(52px * var(--m)) !important; min-width: calc(52px * var(--m)) !important; height: calc(52px * var(--m)) !important; min-height: calc(52px * var(--m)) !important; }
  .mini-transport :global(.ui-button.is-primary svg) { width: calc(26px * var(--m)); height: calc(26px * var(--m)); }
  .mini-body { display: flex; flex-direction: column; min-width: 0; }
  .mini-head { display: flex; align-items: center; gap: calc(8px * var(--m)); min-width: 0; }
  .mini-head > :global(.mini-open) { flex: 1 1 auto; min-width: 0; height: auto; padding: 0; justify-content: flex-start; }
  .mini-line { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--ui-font-normal); font-weight: 600; line-height: 1.35; color: var(--karatala-color-text); }
  .mini-state { display: grid; place-items: center; flex: none; width: 18px; height: 18px; color: var(--karatala-color-focus); }
  .mini-head .mini-position { flex: none; min-width: calc(44px * var(--m)); text-align: end; font-size: var(--ui-font-normal); color: var(--karatala-color-text); }
  .mini-pins { position: relative; height: calc(20px * var(--m)); }
  .mini-pin { position: absolute; top: -2px; display: grid; place-items: center; width: 18px; height: 18px; margin-inline-start: -9px; padding: 0; border: none; background: transparent; color: var(--karatala-color-focus); cursor: pointer; }
  .mini-pin svg { width: 12px; height: 12px; }
  .mini-scale { --track: calc(8px * var(--m)); --knob: calc(20px * var(--m)); position: relative; height: calc(28px * var(--m)); }
  .mini-track, .mini-fill { position: absolute; inset-inline-start: 0; top: calc(50% - var(--track) / 2); height: var(--track); border-radius: calc(var(--track) / 2); pointer-events: none; }
  .mini-track { inset-inline-end: 0; background: color-mix(in srgb, var(--karatala-color-neutral) 93%, var(--karatala-color-background)); }
  .mini-fill { background: var(--karatala-color-accent); }
  /* A chapter start is a 2 px gap of the panel color in the bar. */
  .mini-tick { position: absolute; top: calc(50% - var(--track) / 2); width: 2px; height: var(--track); margin-inline-start: -1px; background: var(--mini-panel); pointer-events: none; }
  .mini-knob { position: absolute; top: calc(50% - var(--knob) / 2); width: var(--knob); height: var(--knob); margin-inline-start: calc(var(--knob) / -2); border-radius: 50%; background: var(--karatala-color-text); pointer-events: none; }
  .mini-range { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
  .mini-range:disabled { cursor: default; }
  /* Tools: equal cells with 2 px between them (speed wider), no surface at rest, the accent surface when on, icons at full brightness like the other buttons. */
  .mini-player.is-wide .mini-tools { display: flex; align-items: center; gap: 2px; }
  .mini-tools :global(.play-modes) { gap: 2px; }
  .mini-player.is-wide :is(.mini-tools, .mini-queue) :global(.ui-button.is-icon) { width: calc(44px * var(--m)) !important; min-width: calc(44px * var(--m)) !important; max-width: none !important; height: calc(44px * var(--m)) !important; min-height: calc(44px * var(--m)) !important; border-radius: 8px; background: transparent; box-shadow: none; color: var(--karatala-color-text); }
  .mini-player.is-wide :is(.mini-tools, .mini-queue) :global(.ui-button.is-icon svg) { width: 16px; height: 16px; opacity: 1; }
  .mini-player.is-wide :is(.mini-tools, .mini-queue) :global(.ui-button.is-icon.is-active), .mini-player.is-wide :is(.mini-tools, .mini-queue) :global(.ui-button.is-icon[aria-pressed="true"]) { background: var(--mini-active); color: var(--app-on-cover); }
  .mini-player.is-wide .mini-tools :global(.speed-control .ui-button) { width: calc(56px * var(--m)) !important; min-width: calc(56px * var(--m)) !important; max-width: none !important; height: calc(44px * var(--m)) !important; min-height: calc(44px * var(--m)) !important; padding: 0; border-radius: 8px; background: transparent !important; box-shadow: none; color: var(--karatala-color-text); }
  .mini-player.is-wide .mini-tools :global(.speed-control :is(.ui-button, .ui-wheel-strip, .ui-wheel-entry)) { font-size: var(--ui-font-normal) !important; font-weight: 600 !important; }
  .mini-player.is-wide .mini-queue { display: flex; margin-inline-start: calc(2px - 24px * var(--m)); }
  /* A touch screen keeps the usual touch size of the application buttons. */
  @media (pointer: coarse) { .mini-player.is-wide :is(.mini-tools, .mini-queue, .mini-transport) :global(.ui-button) { min-width: 40px !important; min-height: 40px !important; } }</style>
