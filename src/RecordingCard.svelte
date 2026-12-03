<script lang="ts">
  import type { Snippet } from "svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import UiSwipeAction from "@karatala/ui-rachana/UiSwipeAction.svelte";
  import { cardSwipes, recordingSwipeActions } from "./card-swipes";
  import { iconPaths } from "./icon-paths";
  import RecordingCover from "./RecordingCover.svelte";
  import RecordingResourceLinks from "./RecordingResourceLinks.svelte";
  import { highlightedExcerpt } from "./saved-items";
  import type { RecordingCardAction, RecordingCardData } from "./recording-card";
  let { data, view = "compact", russian = false, query = "", primary, edit, share, onread, onqueue, ontrash,
    queueDisabled = false, trashDisabled = false, menuActions = [], selection, details, footer, children }: {
    data: RecordingCardData; view?: "compact" | "covers" | "text"; russian?: boolean; query?: string;
    primary?: RecordingCardAction; edit?: RecordingCardAction; share?: RecordingCardAction; menuActions?: RecordingCardAction[];
    onread?: (mediaId: string, recordId: string) => unknown; onqueue?: (afterCurrent: boolean) => unknown;
    ontrash?: () => unknown; queueDisabled?: boolean; trashDisabled?: boolean;
    selection?: Snippet; details?: Snippet; footer?: Snippet; children?: Snippet;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const hasSummary = $derived(data.resources.length > 0 || data.listenedSeconds >= 60 || !!details);
  let menu = $state<UiContextMenu>();
  const menuLabel = $derived(text("Recording actions", "Действия с записью"));
  const actions = $derived({
    edit, share,
    next: onqueue && { label: text("Play next", "После текущей"), path: iconPaths.forward, disabled: queueDisabled, run: () => onqueue?.(true) },
    append: onqueue && { label: text("Add to end of queue", "В конец очереди"), path: iconPaths.playlist, tone: "primary" as const, disabled: queueDisabled, run: () => onqueue?.(false) },
    trash: ontrash && { label: text("Move to Trash", "В корзину"), path: iconPaths.delete, tone: "danger" as const, disabled: trashDisabled, run: () => ontrash?.() },
  });
  const items = $derived([actions.next, actions.append, actions.edit, actions.share, ...menuActions, actions.trash].filter((action): action is RecordingCardAction => !!action));
  const leftActions = $derived(recordingSwipeActions($cardSwipes.left, actions));
  const rightActions = $derived(recordingSwipeActions($cardSwipes.right, actions));
</script>

{#snippet more()}
  {#if items.length}
    <UiContextMenu bind:this={menu} label={menuLabel} actionsFor={() => items} holdOnControls={false}>
      <UiButton label={menuLabel} path={iconPaths.more} variant="icon" size={28} aria-haspopup="menu" onclick={event => menu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} />
    </UiContextMenu>
  {/if}
{/snippet}
{#snippet title()}
  {#each highlightedExcerpt(data.title || text("Untitled recording", "Запись без названия"), query) as part}{#if part.matched}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}
{/snippet}

<UiSwipeAction label={data.title || text("Recording", "Запись")} {leftActions} {rightActions}>
<article class="recording-card" class:covers={view === "covers"} class:text-only={view === "text"}>
  {#if view === "text"}
    {#if primary}<UiButton label={primary.label} variant="icon" path={primary.path} disabled={primary.disabled} onclick={() => primary?.run()} />{/if}
    <span class="text-title">{@render title()}</span>
    {@render more()}
  {:else}
  <div class="card-overview" class:artwork-strip={view === "compact" && !hasSummary} class:many-resources={data.resources.length >= 4}>
    <div class="artwork"><RecordingCover src={data.cover} video={data.video} /></div>
    {#if hasSummary}<div class="recording-info">
      {#if data.resources.length}<div class="resources"><RecordingResourceLinks resources={data.resources} mediaId={data.mediaId} {russian} {onread} compact={view === "covers"} /></div>{/if}
      {#if data.listenedSeconds >= 60}<small title={`${text("Listened about", "Прослушано около")} ${Math.max(1, Math.round(data.listenedSeconds / 60))} ${text("min", "мин")}`}>~{Math.max(1, Math.round(data.listenedSeconds / 60))} {text("min", "мин")}</small>{/if}
      {@render details?.()}
    </div>{/if}
    <div class="recording-actions">
      {#if primary}<UiButton label={primary.label} variant="icon" shape="circle" tone="primary" size={36} iconSize={24} path={primary.path} disabled={primary.disabled} onclick={() => primary?.run()} />{/if}
      {@render selection?.()}
      {@render more()}
    </div>
  </div>
  <h3>{@render title()}</h3>
  {#if footer}<div class="card-footer">{@render footer()}</div>{/if}
  {#if children}<div class="card-content">{@render children()}</div>{/if}
  {/if}
</article>
</UiSwipeAction>

<style>
  .recording-card { container-type: inline-size; display: grid; align-content: start; gap: 4px; min-width: 0; padding: 6px; border-radius: 6px; background: var(--ui-subtle-surface); }
  .card-overview { display: grid; grid-template-columns: minmax(0, min(29%, 96px)) minmax(0, 1fr) auto; gap: 3px 6px; align-items: start; }
  .artwork { position: relative; grid-area: 1 / 1; align-self: stretch; min-width: 0; --recording-cover-width: 100%; }
  .artwork::before { content: ""; display: block; aspect-ratio: 16 / 9; }
  .artwork :global(.recording-cover) { position: absolute; inset: 0; height: 100%; }
  .artwork-strip { grid-template-columns: minmax(0, 1fr) auto; align-items: center; }
  .artwork-strip .artwork { height: clamp(36px, 16cqi, 54px); }
  .artwork-strip .artwork::before { content: none; }
  .artwork-strip .recording-actions { grid-column: 2; }
  .text-only { display: flex; align-items: center; gap: 6px; padding: 4px; }
  .text-title { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .recording-info { grid-area: 1 / 2; display: grid; align-content: start; gap: 2px; min-width: 0; }
  .resources { display: flex; flex-wrap: wrap; align-items: center; gap: 0 2px; min-width: 0; }
  .recording-actions { grid-area: 1 / 3; display: flex; align-items: center; gap: 2px; justify-self: end; }
  .recording-info:empty, .card-footer:empty, .card-content:empty { display: none; }
  h3 { margin: 0; min-width: 0; overflow-wrap: anywhere; font-size: 13px; line-height: 1.35; font-weight: 600; }
  small { font-size: 10px; color: var(--ui-text-muted); overflow-wrap: anywhere; }
  mark { color: var(--ui-text-bright); background: color-mix(in srgb, var(--ui-accent) 32%, transparent); }
  .card-content, .card-footer { min-width: 0; }
  .card-footer { text-align: right; font-size: 10px; color: var(--ui-text-muted); overflow-wrap: anywhere; }

  .covers .card-overview { grid-template-columns: minmax(0, 1fr) clamp(76px, 29%, 128px); }
  .covers .artwork { grid-column: 1; grid-row: 1 / 3; }
  .covers .recording-actions { grid-column: 2; grid-row: 1; justify-self: end; }
  .covers .recording-info { grid-column: 2; grid-row: 2; align-self: end; justify-items: end; text-align: end; }
  .covers .resources { justify-content: flex-end; gap: 0; }
  @container (max-width: 248px) {
    .recording-card .many-resources { grid-template-columns: minmax(0, 1fr) auto; }
    .many-resources .artwork { grid-area: 1 / 1; }
    .many-resources .recording-actions { grid-area: 1 / 2; }
    .many-resources .recording-info { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; grid-area: 2 / 1 / auto / -1; justify-self: stretch; text-align: start; }
  }
</style>
