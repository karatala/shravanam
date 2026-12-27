<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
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

<!-- A small number at the lower right of an icon gives the count of saved items when there are two or more. -->
{#each resources as resource (resource.kind)}
  {@const caption = captions[resource.kind][russian ? 1 : 0] + " · " + resource.count}
  <span class="slot">
  {#if onread && mediaId}
    <UiButton label={caption} variant="icon" path={iconPaths[icons[resource.kind]]} size={compact ? "small" : "medium"} onclick={() => onread!(mediaId!, resource.recordId)} />
  {:else}
    <span class="resource" class:compact role="img" aria-label={caption} title={caption}><Icon name={icons[resource.kind]} size={compact ? 14 : 16} /></span>
  {/if}
  {#if resource.count > 1}<span class="count" aria-hidden="true">{resource.count > 99 ? "99+" : resource.count}</span>{/if}
  </span>
{/each}

<style>
  .resource { display: inline-grid; place-items: center; width: var(--karatala-control-medium); height: var(--karatala-control-medium); color: var(--karatala-color-muted); }
  .compact { width: var(--karatala-control-small); height: var(--karatala-control-small); }
  .slot { position: relative; display: inline-flex; }
  .count { position: absolute; inset-inline-end: -3px; inset-block-end: -2px; min-width: var(--karatala-icon-small); padding: 0 var(--app-space-half); border-radius: var(--app-radius-control); background: var(--karatala-color-background); color: var(--karatala-color-text); font-size: var(--app-font-badge); font-weight: 600; line-height: 12px; text-align: center; font-variant-numeric: tabular-nums; pointer-events: none; }
</style>
