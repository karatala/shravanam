<script lang="ts">
  import type { Snippet } from "svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import RecordingCover from "./RecordingCover.svelte";
  import RecordingResourceLinks from "./RecordingResourceLinks.svelte";
  import { highlightedExcerpt } from "./saved-items";
  import type { RecordingCardAction, RecordingCardData } from "./recording-card";
  let { data, view = "compact", russian = false, query = "", primary, edit, share, onread, details, footer, actions, secondary, children }: { data: RecordingCardData; view?: "compact" | "covers"; russian?: boolean; query?: string; primary?: RecordingCardAction; edit?: RecordingCardAction; share?: RecordingCardAction; onread?: (mediaId: string, recordId: string) => unknown; details?: Snippet; footer?: Snippet; actions?: Snippet; secondary?: Snippet; children?: Snippet } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
</script>

<article class="recording-card" class:covers={view === "covers"}>
  <div class="card-overview" class:many-resources={data.resources.length >= 4}>
    <div class="artwork"><RecordingCover src={data.cover} video={data.video} /></div>
    <div class="recording-info">
      {#if data.resources.length}<div class="resources"><RecordingResourceLinks resources={data.resources} mediaId={data.mediaId} {russian} {onread} compact={view === "covers"} /></div>{/if}
      {#if data.listenedSeconds >= 60}<small title={`${text("Listened about", "Прослушано около")} ${Math.max(1, Math.round(data.listenedSeconds / 60))} ${text("min", "мин")}`}>~{Math.max(1, Math.round(data.listenedSeconds / 60))} {text("min", "мин")}</small>{/if}
      {@render details?.()}
    </div>
    <div class="recording-actions">
      {#if primary}<UiButton label={primary.label} variant="icon" shape="circle" tone="primary" size={36} iconSize={24} path={primary.path} disabled={primary.disabled} onclick={() => primary?.run()} />{/if}
      <div class="secondary">{#if edit}<UiButton label={edit.label} variant="icon" path={edit.path} disabled={edit.disabled} onclick={() => edit?.run()} />{/if}{#if share}<UiButton label={share.label} variant="icon" path={share.path} disabled={share.disabled} onclick={() => share?.run()} />{/if}{@render secondary?.()}</div>
    </div>
  </div>
  <h3>{#each highlightedExcerpt(data.title || text("Untitled recording", "Запись без названия"), query) as part}{#if part.matched}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}</h3>
  {#if footer}<div class="card-footer">{@render footer()}</div>{/if}
  {#if actions}<div class="extra-actions">{@render actions()}</div>{/if}
  {#if children}<div class="card-content">{@render children()}</div>{/if}
</article>

<style>
  .recording-card { container-type: inline-size; display: grid; align-content: start; gap: 4px; min-width: 0; padding: 6px; border-radius: 6px; background: var(--ui-subtle-surface); }
  .card-overview { display: grid; grid-template-columns: minmax(0, min(29%, 96px)) minmax(0, 1fr) auto; gap: 3px 6px; align-items: start; }
  .artwork { grid-area: 1 / 1; min-width: 0; --recording-cover-width: 100%; }
  .recording-info { grid-area: 1 / 2; display: grid; align-content: start; gap: 2px; min-width: 0; }
  .resources { display: flex; flex-wrap: wrap; align-items: center; gap: 0 2px; min-width: 0; }
  .recording-actions { grid-area: 1 / 3; display: grid; gap: 2px; justify-items: center; justify-self: end; }
  .secondary { display: flex; justify-content: center; }
  .secondary:empty, .recording-info:empty, .card-footer:empty, .extra-actions:empty, .card-content:empty { display: none; }
  h3 { margin: 0; min-width: 0; overflow-wrap: anywhere; font-size: 13px; line-height: 1.35; font-weight: 600; }
  small { font-size: 10px; color: var(--ui-text-muted); overflow-wrap: anywhere; }
  mark { color: var(--ui-text-bright); background: color-mix(in srgb, var(--ui-accent) 32%, transparent); }
  .card-content, .extra-actions, .card-footer { min-width: 0; }
  .card-footer { text-align: right; font-size: 10px; color: var(--ui-text-muted); overflow-wrap: anywhere; }
  .extra-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
  .covers .card-overview { grid-template-columns: minmax(0, 1fr) clamp(76px, 29%, 128px); }
  .covers .artwork { grid-column: 1; grid-row: 1 / 3; }
  .covers .recording-actions { grid-column: 2; grid-row: 1; justify-self: end; }
  .covers .recording-info { grid-column: 2; grid-row: 2; align-self: end; justify-items: end; text-align: end; }
  .covers .resources { justify-content: flex-end; gap: 0; }
  @container (max-width: 248px) {
    .recording-card .many-resources { grid-template-columns: minmax(0, 1fr) auto; }
    .many-resources .artwork { grid-area: 1 / 1; }
    .recording-card:not(.covers) .many-resources .artwork { max-width: 96px; }
    .many-resources .recording-actions { grid-area: 1 / 2; }
    .many-resources .recording-info { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; grid-area: 2 / 1 / auto / -1; justify-self: stretch; text-align: start; }
  }
</style>
