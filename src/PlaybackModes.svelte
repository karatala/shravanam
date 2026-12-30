<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { nextRepeatMode } from "./playback-modes";
  import type { PlaybackCommand, PlaybackState } from "./playback";

  /**
   * only: the buttons to show. filled: false for flat buttons; an on mode then gets its surface anyway, because a pressed toggle with a surface has the accent fill of the shared rule (owner request of 2026-12-29), and no own colors are used.
   * bare: the buttons without their wrapper, for a segment group, so the group gives the outer buttons its corners.
   */
  let { playback, russian, disabled, only, filled = true, bare = false, oncommand }: { playback: PlaybackState; russian: boolean; disabled: boolean; only?: readonly ("repeat" | "shuffle" | "ab")[]; filled?: boolean; bare?: boolean; oncommand: (command: PlaybackCommand) => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const shows = (button: "repeat" | "shuffle" | "ab") => !only || only.includes(button);
  // A player without a queue repeats only the open recording and has nothing to shuffle.
  const hasQueue = $derived(playback.shuffle !== undefined);
  const repeatLabel = $derived(playback.repeat === "one" ? text("Repeat: this recording", "Повтор: эта запись") : playback.repeat === "queue" ? text("Repeat: whole queue", "Повтор: вся очередь") : text("Repeat: off", "Повтор: выключен"));
  const shuffleLabel = $derived(playback.shuffle ? text("Shuffle: on", "Случайный порядок: включён") : text("Shuffle: off", "Случайный порядок: выключен"));
  const loopLabel = $derived(!playback.abLoop ? text("A-B repeat: set the start", "Повтор A-B: отметить начало") : playback.abLoop.end === undefined ? text("A-B repeat: set the end", "Повтор A-B: отметить конец") : text("A-B repeat: turn off", "Повтор A-B: выключить"));
  const repeatOn = $derived(playback.repeat !== "off"), shuffleOn = $derived(!!playback.shuffle);
  // A-B is on from its start point; the icon tells the start point from the whole segment.
  const loopOn = $derived(!!playback.abLoop);
</script>

{#snippet buttons()}
  {#if shows("repeat")}<UiButton label={repeatLabel} variant="icon" filled={filled || repeatOn} size="large" path={iconPaths[playback.repeat === "one" ? "repeatOne" : "repeat"]} active={repeatOn} {disabled} onclick={() => oncommand({ type: "repeat", value: nextRepeatMode(playback.repeat ?? "off", hasQueue) })} />{/if}
  {#if hasQueue && shows("shuffle")}<UiButton label={shuffleLabel} variant="icon" filled={filled || shuffleOn} size="large" path={iconPaths.shuffle} active={shuffleOn} {disabled} onclick={() => oncommand({ type: "shuffle", value: !playback.shuffle })} />{/if}
  {#if shows("ab")}<UiButton label={loopLabel} variant="icon" filled={filled || loopOn} size="large" path={iconPaths[playback.abLoop && playback.abLoop.end === undefined ? "abLoopStart" : "abLoop"]} active={loopOn} disabled={disabled || !playback.audioAuditionReady} onclick={() => { if (playback.currentId) oncommand({ type: "ab-loop", id: playback.currentId }); }} />{/if}
{/snippet}

{#if playback.repeat !== undefined}
  {#if bare}{@render buttons()}{:else}<div class="play-modes" role="group" aria-label={text("Playback modes", "Режимы воспроизведения")}>{@render buttons()}</div>{/if}
{/if}

<style>
  .play-modes { display: flex; align-items: center; justify-content: center; gap: var(--app-space-2); }
</style>
