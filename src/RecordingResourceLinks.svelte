<script lang="ts">
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import Icon from "./Icon.svelte";
  import { iconPaths } from "./icon-paths";
  import type { RecordingCardData } from "./recording-card";

  let { resources, mediaId, russian, compact = false, onread }: {
    resources: RecordingCardData["resources"]; mediaId?: string | null; russian: boolean; compact?: boolean;
    onread?: (mediaId: string, recordId: string) => unknown;
  } = $props();
  const captions = {
    bookmark: ["Bookmarks", "Закладки"], note: ["Notes", "Заметки"], description: ["Description", "Описание"],
    subtitle: ["Subtitles", "Субтитры"], comment: ["Comments", "Комментарии"], chapter: ["Chapters", "Главы"],
  } as const;
  const icons = { bookmark: "bookmark", note: "note", description: "description", subtitle: "subtitles", comment: "comment", chapter: "chapter" } as const;
</script>

{#each resources as resource (resource.kind)}
  {@const caption = captions[resource.kind][russian ? 1 : 0] + " · " + resource.count}
  {#if onread && mediaId}
    <UiButton label={caption} variant="icon" path={iconPaths[icons[resource.kind]]} size={compact ? 22 : 26} iconSize={17} onclick={() => onread!(mediaId!, resource.recordId)} />
  {:else}
    <span class="resource" class:compact role="img" aria-label={caption} title={caption}><Icon name={icons[resource.kind]} size={17} /></span>
  {/if}
{/each}

<style>
  .resource { display: inline-grid; place-items: center; width: 26px; height: 26px; color: var(--ui-text-muted); }
  .compact { width: 22px; height: 22px; }
</style>
