<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiWheelButton from "@karatala/ui-rachana/UiWheelButton.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import UiNumberStepper from "@karatala/ui-rachana/UiNumberStepper.svelte";
  import PlaybackModes from "./PlaybackModes.svelte";
  import { iconPaths } from "./icon-paths";
  import type { MediaItem, PlaybackCommand, PlaybackState } from "./playback";
  import type { PlayerButtonId } from "./player-buttons";
  import type { SleepCommand } from "./sleep";

  /** One button of the set in Settings, View, "Player buttons". inPlayer: the speed offers its own value, and only the Player has the custom speed popup. grouped: in a segment group the button has the segment surface; else it is flat and gets the accent fill only while it is on (shared toggle rule). */
  let { id, inPlayer, grouped, russian, playback, current, ready, bookmarkDisabled, speed, speedOptions, coupledTape, queuedCount, queueOpen, sleepOn, command, addBookmark, openQueue, sleepCommand, openFiles }: {
    id: PlayerButtonId; inPlayer: boolean; grouped: boolean; russian: boolean;
    playback: PlaybackState; current: MediaItem | undefined; ready: boolean; bookmarkDisabled: boolean;
    speed: number; speedOptions: { value: string; label: string }[]; coupledTape: boolean; queuedCount: number; queueOpen: boolean; sleepOn: boolean;
    command: (action: PlaybackCommand) => Promise<void>; addBookmark: () => Promise<void>; openQueue: (event: MouseEvent) => void; sleepCommand: (action: SleepCommand) => Promise<void>; openFiles: () => Promise<void>;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let customSpeedOpen = $state(false);
  let customSpeedAnchor = $state<HTMLElement>();
</script>

{#if id === "bookmark"}<UiButton label={text("Add bookmark", "Добавить закладку")} variant="icon" size="large" filled={grouped} path={iconPaths.bookmarkAdd} disabled={bookmarkDisabled} onclick={addBookmark} />
{:else if id === "ab" || id === "repeat" || id === "shuffle"}<PlaybackModes only={[id]} filled={grouped} bare={grouped} {playback} {russian} disabled={!ready || !current} oncommand={command} />
{:else if id === "speed"}
  {#if inPlayer}<span class="speed-control" class:ui-segment-part={grouped} bind:this={customSpeedAnchor}><UiWheelButton class="is-inline" wheel label={text("Speed", "Скорость")} value={String(speed)} options={speedOptions} disabled={!current || coupledTape} onchange={value => { if (value === "custom") customSpeedOpen = true; else command({ type: "speed", value: Number(value) }); }} /></span>
  <UiMiniPopup bind:open={customSpeedOpen} anchorElement={customSpeedAnchor} label={text("Custom speed", "Своя скорость")} width={200} align="end" initialFocus="input">
    <UiNumberStepper label={text("Speed", "Скорость")} value={speed} min={0.25} max={3} step={0.05} largeStep={0.25} decimalPlaces={2} allowFractionalInput suffix="×" field={{ onchange: event => { if (event.currentTarget.reportValidity()) command({ type: "speed", value: Number(event.currentTarget.value) }); } }} />
  </UiMiniPopup>
  {:else}<span class="speed-control" class:ui-segment-part={grouped}><UiWheelButton class="is-inline" wheel label={text("Speed", "Скорость")} value={String(speed)} options={speedOptions.filter(option => option.value !== "custom")} disabled={!current || coupledTape} onchange={value => command({ type: "speed", value: Number(value) })} /></span>{/if}
{:else if id === "queue"}<UiButton label={text("Playback queue", "Очередь воспроизведения")} path={iconPaths.playlist} variant="icon" filled={grouped || queuedCount > 0} size="large" active={queuedCount > 0} aria-expanded={queueOpen} onclick={openQueue} />
{:else if id === "sleep"}<UiButton label={sleepOn ? text("Sleep timer: on", "Таймер сна: включён") : text("Sleep timer: off", "Таймер сна: выключен")} path={iconPaths.moon} variant="icon" filled={grouped || sleepOn} size="large" active={sleepOn} onclick={() => sleepCommand({ type: sleepOn ? "stop" : "start" })} />
{:else}<UiButton label={text("Open files", "Открыть файлы")} path={iconPaths.folderOpen} variant="icon" filled={grouped} size="large" onclick={() => void openFiles()} />{/if}

<style>
  .speed-control { --wheel-inline-radius: var(--karatala-radius-control, 5px); }
  .speed-control :global(.ui-button) { font-weight: 600; }
  /* One fixed width for every speed, also a custom one such as 1.25×, so the buttons beside it never move. */
  .speed-control :global(.ui-wheel-button.is-inline .ui-combo-trigger.ui-button.ui-combo-trigger) { box-sizing: border-box; width: 48px; min-width: 48px; justify-content: center; }
</style>
