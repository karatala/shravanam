<script lang="ts">
  import type { Snippet } from "svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import RecordingCover from "./RecordingCover.svelte";
  import Icon from "./Icon.svelte";
  import { highlightedExcerpt } from "./saved-items";
  import { iconPaths } from "./icon-paths";
  import type { RecordingCardAction, RecordingCardData } from "./recording-card";
  let { data, view = "compact", russian = false, query = "", primary, edit, share, onread, details, footer, actions, secondary, children }: { data: RecordingCardData; view?: "compact" | "covers"; russian?: boolean; query?: string; primary?: RecordingCardAction; edit?: RecordingCardAction; share?: RecordingCardAction; onread?: (mediaId: string, recordId: string) => unknown; details?: Snippet; footer?: Snippet; actions?: Snippet; secondary?: Snippet; children?: Snippet } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const labels = $derived({ bookmark: text("Bookmarks", "Закладки"), note: text("Notes", "Заметки"), description: text("Descriptions", "Описания"), subtitle: text("Subtitles", "Субтитры"), comment: text("Comments", "Комментарии"), chapter: text("Chapters", "Главы") });
  const icons = { bookmark: "bookmark", note: "note", description: "description", subtitle: "subtitles", comment: "comment", chapter: "chapter" } as const;
</script>

<article class="recording-card" class:covers={view === "covers"}>
  <div class="artwork"><RecordingCover src={data.cover} video={data.video} /></div>
  <div class="recording-info">
    <div class="resources">{#each data.resources as resource (resource.kind)}
      {#if onread && data.mediaId}<UiButton label={`${labels[resource.kind]} · ${resource.count}`} variant="icon" path={iconPaths[icons[resource.kind]]} size={view === "covers" ? 22 : 26} iconSize={17} onclick={() => onread!(data.mediaId!, resource.recordId)} />
      {:else}<span class="resource" role="img" aria-label={`${labels[resource.kind]} · ${resource.count}`} title={`${labels[resource.kind]} · ${resource.count}`}><Icon name={icons[resource.kind]} size={17} /></span>{/if}
    {/each}</div>
    {#if data.listenedSeconds >= 60}<small title={`${text("Listened about", "Прослушано около")} ${Math.max(1, Math.round(data.listenedSeconds / 60))} ${text("min", "мин")}`}>~{Math.max(1, Math.round(data.listenedSeconds / 60))} {text("min", "мин")}</small>{/if}
    {@render details?.()}
  </div>
  <div class="recording-actions">
    <div class="primary">{#if primary}<UiButton label={primary.label} variant="icon" shape="circle" tone="primary" size={36} iconSize={24} path={primary.path} disabled={primary.disabled} onclick={() => primary?.run()} />{/if}</div>
    <div class="secondary">{#if edit}<UiButton label={edit.label} variant="icon" path={edit.path} disabled={edit.disabled} onclick={() => edit?.run()} />{/if}{#if share}<UiButton label={share.label} variant="icon" path={share.path} disabled={share.disabled} onclick={() => share?.run()} />{/if}{@render secondary?.()}</div>
  </div>
  <h3>{#each highlightedExcerpt(data.title || text("Untitled recording", "Запись без названия"), query) as part}{#if part.matched}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}</h3>
  {#if footer}<div class="card-footer">{@render footer()}</div>{/if}
  {#if actions}<div class="extra-actions">{@render actions()}</div>{/if}
  {#if children}<div class="card-content">{@render children()}</div>{/if}
</article>

<style>
  .recording-card { display: grid; grid-template-columns: minmax(0, 120px) minmax(44px, 1fr) var(--recording-action-width, 52px); gap: 6px 8px; align-items: start; min-width: 0; padding: 8px; border-radius: 6px; background: var(--ui-subtle-surface); }
  .recording-card:has(.secondary > :global(:nth-child(3))) { --recording-action-width: 76px; }
  .artwork { min-width: 0; --recording-cover-width: 100%; }
  .artwork :global(.recording-cover) { width: 100%; }
  .recording-info { display: grid; align-content: start; gap: 4px; min-width: 0; }
  .resources { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; min-width: 0; }
  .resource { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; color: var(--ui-text-muted); }
  .recording-actions { display: grid; gap: 4px; justify-items: center; }
  .primary { display: flex; justify-content: center; width: 52px; height: 36px; }
  .secondary { display: flex; justify-content: center; gap: 0; min-height: 26px; }
  h3 { grid-column: 1 / -1; margin: 0; min-width: 0; overflow-wrap: anywhere; font-size: 13px; font-weight: 600; }
  small { font-size: 10px; color: var(--ui-text-muted); overflow-wrap: anywhere; }
  mark { color: var(--ui-text-bright); background: color-mix(in srgb, var(--ui-accent) 32%, transparent); }
  .card-content, .extra-actions, .card-footer { grid-column: 1 / -1; min-width: 0; }
  .card-footer { text-align: right; font-size: 10px; color: var(--ui-text-muted); overflow-wrap: anywhere; }
  .extra-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
  .covers { grid-template-columns: minmax(0, 1fr) clamp(max(66px, var(--recording-action-width, 52px)), 29%, 134px); }
  .covers .artwork { grid-column: 1; grid-row: 1 / 3; }
  .covers .recording-actions { grid-column: 2; grid-row: 1; justify-self: end; }
  .covers .recording-info { grid-column: 2; grid-row: 2; align-self: end; justify-items: end; text-align: end; }
  .covers .resources { justify-content: flex-end; gap: 0; }
  .covers .resource { width: 22px; height: 22px; }
  .covers h3 { grid-row: 3; }
  @media (max-width: 540px) { .recording-card { padding: 6px; gap: 4px 6px; } .recording-card:not(.covers) { grid-template-columns: minmax(0, 96px) minmax(44px, 1fr) var(--recording-action-width, 52px); } }
</style>
