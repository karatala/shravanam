<script lang="ts">
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { sourceToolbar } from "./source-toolbar";
  import type { DownloadChoice } from "./download-choice";

  let { russian, choice, onchange }: { russian: boolean; choice: DownloadChoice; onchange: (choice: DownloadChoice) => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
</script>

<UiSegmentedGroup label={text("Download format", "Формат скачивания")} hover="color">
  <UiSegmentedButton label={text("Audio", "Аудио")} text={text("Audio", "Аудио")} path={iconPaths.volume} fillWidth active={choice.audioOnly} onclick={() => onchange({ ...choice, audioOnly: true })} />
  <UiSegmentedButton label={text("Video", "Видео")} text={text("Video", "Видео")} path={iconPaths.watch} fillWidth active={!choice.audioOnly} onclick={() => onchange({ ...choice, audioOnly: false })} />
</UiSegmentedGroup>
{#if !choice.audioOnly}
  <UiSegmentedGroup label={text("Video quality", "Качество видео")} hover="color">
    {#each sourceToolbar.qualities as value}
      <UiSegmentedButton label={`${value}p`} text={`${value}p`} fillWidth active={choice.quality === value} onclick={() => onchange({ ...choice, quality: value })} />
    {/each}
  </UiSegmentedGroup>
{/if}
