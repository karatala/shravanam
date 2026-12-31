<script lang="ts">
  import type { Snippet } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import SeekIcon from "./SeekIcon.svelte";
  import { iconPaths } from "./icon-paths";
  import type { PlaybackCommand, PlaybackState } from "./playback";
  import { playerSideRoom, type PlayerButtonId } from "./player-buttons";

  /** The control row (owner request of 2026-12-29): each side and Back, Play and Forward are a shared segment group, as in the style guide; the mini player shows the same buttons without groups. */
  let { russian, sideButtons, button, playback, hasRecording, opening, canSeek, compact, rowWidth = $bindable(0), command, seekBy }: {
    russian: boolean; sideButtons: { left: PlayerButtonId[]; right: PlayerButtonId[] };
    /** Draws one side button: its id, "in the Player" and "in a group". */
    button: Snippet<[PlayerButtonId, boolean, boolean]>;
    playback: PlaybackState; hasRecording: boolean;
    /** Another recording is opening. */
    opening: boolean; canSeek: boolean;
    /** The compact player of a phone. */
    compact: boolean; rowWidth?: number;
    command: (action: PlaybackCommand) => Promise<void>; seekBy: (seconds: number) => void;
  } = $props();
  /** The cells of both side groups have one width: 40 px, or less on a narrow row. */
  const sideCell = $derived(rowWidth > 0 ? Math.min(40, Math.floor(playerSideRoom(rowWidth) / Math.max(1, sideButtons.left.length, sideButtons.right.length))) : 40);
  const text = (english: string, translation: string) => russian ? translation : english;
</script>

<div class="control-row" bind:clientWidth={rowWidth} style:--side-cell={`${sideCell}px`}>
  <div class="row-side start">{#if sideButtons.left.length}<UiSegmentedGroup class="player-side" label={text("Player buttons", "Кнопки плеера")} shape="pill" even hover="color" size="large">{#each sideButtons.left as id (id)}{@render button(id, true, true)}{/each}</UiSegmentedGroup>{/if}</div>
  <UiSegmentedGroup class="transport" label={text("Playback", "Воспроизведение")} shape="pill" hover="color" size="large">
    <UiButton class="seek-button back" label={text(`Back ${playback.backward} seconds`, `Назад ${playback.backward} секунд`)} variant="icon" size="large" disabled={!canSeek || opening} onclick={() => seekBy(-playback.backward)}><SeekIcon seconds={playback.backward} size={compact ? 20 : 28} /></UiButton>
    <UiButton class="play-button" tone="primary" shape="circle" size={42} iconSize={20} label={playback.paused ? text("Play", "Воспроизвести") : text("Pause", "Пауза")} disabled={!hasRecording || playback.loading && !playback.opening && !opening} onclick={() => command({ type: "toggle" })} variant="icon" path={iconPaths[playback.paused ? "play" : "pause"]} />
    <UiButton class="seek-button forward" label={text(`Forward ${playback.forward} seconds`, `Вперёд ${playback.forward} секунд`)} variant="icon" size="large" disabled={!canSeek || opening} onclick={() => seekBy(playback.forward)}><SeekIcon seconds={playback.forward} forward size={compact ? 20 : 28} /></UiButton>
  </UiSegmentedGroup>
  <div class="row-side end">{#if sideButtons.right.length}<UiSegmentedGroup class="player-side" label={text("Player buttons", "Кнопки плеера")} shape="pill" even hover="color" size="large">{#each sideButtons.right as id (id)}{@render button(id, true, true)}{/each}</UiSegmentedGroup>{/if}</div>
</div>

<style>
  /* One control row under the timeline (owner choice of 2026-12-27, "all controls in one row"): side buttons at each edge and Back, round Play and Forward exactly in the middle. It never wraps; buttons that do not fit are in More. */
  .control-row { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: var(--app-space-1); margin-block-start: var(--app-space-2); }
  /* The groups are shared segment groups in the pill shape (owner request of 2026-12-29): the look of the earlier player groups, with the shared accent fill of an on button. Only the variables of the shape are set here. */
  /* The side groups are mirror images (owner note of 2026-12-29): equal cells of 40 px (less on a narrow row) without gaps, so an on button fills its cell up to the group edge. */
  .control-row :global(.player-side) { --ui-segment-pill-cell: var(--side-cell); --ui-segment-pill-height: calc(var(--karatala-control-large) + 4px); max-width: 100%; }
  :global(.compact-dock) .control-row :global(.player-side) { --ui-segment-pill-cell: min(32px, var(--side-cell)); --ui-segment-pill-height: calc(var(--karatala-control-medium) + 2px); }
  .control-row > :global(.transport) { --ui-segment-pill-padding: 2px 8px; --ui-segment-pill-gap: var(--app-space-1); --ui-segment-pill-surface: color-mix(in srgb, var(--karatala-color-accent) 45%, var(--karatala-color-background)); justify-self: center; }
  /* A seek button shows its step in seconds under the arrow, inside the button. The step number is inside the icon, so it keeps full strength to stay readable. */
  .control-row :global(.seek-button) { justify-content: center; padding: 0; }
  .control-row :global(.seek-button.ui-button.is-icon svg) { opacity: 1; }
  .row-side { display: flex; align-items: center; min-width: 0; }
  .row-side.end { justify-content: flex-end; }
  @container (max-width: 210px) { .control-row { gap: var(--app-space-half); } }
  :global(.compact-dock) .control-row { margin-block-start: var(--app-space-1); }
  :global(.compact-dock) .control-row :global(.ui-button.ui-size-large) { width: var(--karatala-control-medium) !important; min-width: var(--karatala-control-medium) !important; height: var(--karatala-control-medium) !important; min-height: var(--karatala-control-medium) !important; }
  :global(.compact-dock) .control-row :global(.play-button.ui-button) { width: var(--karatala-control-large) !important; min-width: var(--karatala-control-large) !important; height: var(--karatala-control-large) !important; min-height: var(--karatala-control-large) !important; }
</style>
