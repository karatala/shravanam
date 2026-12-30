<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import { iconPaths } from "./icon-paths";
  import type { MediaItem, PlaybackCommand, PlaybackState } from "./playback";

  /** The More popup of the Player: Listen/Watch with its labels as the first row, then one flat list of actions. A choice closes the popup. */
  let { russian, modeSupported, actions, playback, current, ready, nativeDesktop, android, command }: {
    russian: boolean; modeSupported: boolean; actions: () => { label: string; path: string; disabled?: boolean; run: () => unknown }[];
    playback: PlaybackState; current: MediaItem | undefined; ready: boolean; nativeDesktop: boolean; android: boolean; command: (action: PlaybackCommand) => Promise<void>;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let moreOpen = $state(false);
  function runMore(action: { run: () => unknown }) { moreOpen = false; action.run(); }
</script>

<UiMiniPopup bind:open={moreOpen} label={text("More", "Ещё")} width={240} align="end" class="more-popup">
  {#snippet trigger(props)}<UiButton size="medium" class="more-trigger" label={text("More", "Ещё")} variant="icon" path={iconPaths.more} {...props} />{/snippet}
  {#if modeSupported}<div class="more-mode"><UiSegmentedGroup label={text("Playback mode", "Режим воспроизведения")} class="more-mode-group" hover="color"><UiSegmentedButton label={text("Listen", "Слушать")} text={text("Listen", "Слушать")} size="large" fillWidth path={iconPaths.volume} labelMode="all" active={playback.audioOnly} disabled={!ready || playback.loading} onclick={() => { moreOpen = false; command({ type: "audio-only", value: true }); }} /><UiSegmentedButton label={text("Watch", "Смотреть")} title={nativeDesktop && current?.kind === "video" && playback.videoWindowOpen === false ? text("Open video window", "Открыть окно видео") : undefined} text={text("Watch", "Смотреть")} size="large" fillWidth path={iconPaths.watch} labelMode="all" active={!playback.audioOnly} disabled={!ready || playback.loading || (android && current?.kind !== "video")} onclick={() => { moreOpen = false; command({ type: "audio-only", value: false }); }} /></UiSegmentedGroup></div>{/if}
  <div class="more-list" role="group" aria-label={text("More", "Ещё")}>{#each actions() as action (action.label)}<UiButton class="more-item" label={action.label} text={action.label} path={action.path} iconSize={20} variant="text" filled={false} disabled={!!action.disabled} onclick={() => runMore(action)} />{/each}</div>
</UiMiniPopup>

<style>
  /* The More popup of the wide Player: Listen/Watch as the first row with labels, then one flat list of actions, 44 px each. */
  .more-mode { padding: var(--app-space-half) var(--app-space-half) var(--app-space-2); }
  .more-mode :global(.ui-segmented-group) { display: flex; width: 100%; }
  .more-mode :global(.ui-segmented-group .ui-button) { flex: 1 1 0 !important; width: auto !important; min-width: 0 !important; max-width: none !important; height: var(--karatala-control-large) !important; white-space: nowrap; writing-mode: horizontal-tb; }
  .more-list { display: flex; flex-direction: column; }
  .more-list :global(.more-item) { justify-content: flex-start; width: 100%; height: var(--karatala-row-double); padding: 0 var(--app-space-4) 0 var(--app-space-3); gap: var(--app-space-2); white-space: nowrap; }
</style>
