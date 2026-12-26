<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { nextRepeatMode } from "./playback-modes";
  import type { PlaybackCommand, PlaybackState } from "./playback";

  /** only: the buttons to show; the wide Player puts A-B at the left of the control row and Repeat and Shuffle at the right. filled: false inside the wide Player capsules, which have their own surface. */
  let { playback, russian, disabled, only, filled = true, oncommand }: { playback: PlaybackState; russian: boolean; disabled: boolean; only?: readonly ("repeat" | "shuffle" | "ab")[]; filled?: boolean; oncommand: (command: PlaybackCommand) => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const shows = (button: "repeat" | "shuffle" | "ab") => !only || only.includes(button);
  // A player without a queue repeats only the open recording and has nothing to shuffle.
  const hasQueue = $derived(playback.shuffle !== undefined);
  const repeatLabel = $derived(playback.repeat === "one" ? text("Repeat: this recording", "Повтор: эта запись") : playback.repeat === "queue" ? text("Repeat: whole queue", "Повтор: вся очередь") : text("Repeat: off", "Повтор: выключен"));
  const shuffleLabel = $derived(playback.shuffle ? text("Shuffle: on", "Случайный порядок: включён") : text("Shuffle: off", "Случайный порядок: выключен"));
  const loopLabel = $derived(!playback.abLoop ? text("A-B repeat: set the start", "Повтор A-B: отметить начало") : playback.abLoop.end === undefined ? text("A-B repeat: set the end", "Повтор A-B: отметить конец") : text("A-B repeat: turn off", "Повтор A-B: выключить"));
</script>

{#if playback.repeat !== undefined}
  <div class="play-modes" role="group" aria-label={text("Playback modes", "Режимы воспроизведения")}>
    {#if shows("repeat")}<UiButton label={repeatLabel} variant="icon" {filled} size={32} iconSize={20} path={iconPaths[playback.repeat === "one" ? "repeatOne" : "repeat"]} active={playback.repeat !== "off"} {disabled} onclick={() => oncommand({ type: "repeat", value: nextRepeatMode(playback.repeat ?? "off", hasQueue) })} />{/if}
    {#if hasQueue && shows("shuffle")}<UiButton label={shuffleLabel} variant="icon" {filled} size={32} iconSize={20} path={iconPaths.shuffle} active={playback.shuffle} {disabled} onclick={() => oncommand({ type: "shuffle", value: !playback.shuffle })} />{/if}
    {#if shows("ab")}<UiButton label={loopLabel} variant="icon" {filled} size={32} iconSize={20} path={iconPaths[playback.abLoop && playback.abLoop.end === undefined ? "abLoopStart" : "abLoop"]} active={!!playback.abLoop} disabled={disabled || !playback.audioAuditionReady} onclick={() => { if (playback.currentId) oncommand({ type: "ab-loop", id: playback.currentId }); }} />{/if}
  </div>
{/if}

<style>
  .play-modes { display: flex; align-items: center; justify-content: center; gap: 10px; }
</style>
