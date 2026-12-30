<script lang="ts">
  import { tick } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import DetailsTabsBar from "./DetailsTabsBar.svelte";
  import RecordingSearchButton from "./RecordingSearchButton.svelte";
  import MarkerSelectionBar from "./MarkerSelectionBar.svelte";
  import type LibraryPanel from "./LibraryPanel.svelte";
  import type { Library } from "./data/model";
  import type { DetailsOption, DetailsTab } from "./details-tabs";
  import type { SearchResult } from "./search-results";
  import { appearAgain } from "./expand-motion";
  import { iconPaths } from "./icon-paths";
  import { picturesOff } from "./night-pictures";
  import { listeningProgress, type RecordingCardData } from "./recording-card";

  /** The head of the recording page: the cover, the title, the edit pencil, the round Play button, and the details tabs with the search. */
  let { russian, card, title, library, hasMaterials, targetId, editing, playDisabled, counts, tab = $bindable(), selection, panel, height = $bindable(0), onplay, onopenresult }: {
    russian: boolean; card: RecordingCardData | undefined; title: string; library: Library | null; hasMaterials: boolean; targetId: string | null; editing: boolean; playDisabled: boolean;
    counts: Record<string, number | undefined>; tab: DetailsTab;
    /** The selected markers: their bar replaces the tabs. */
    selection: { count: number } | null;
    panel: LibraryPanel | undefined; height?: number;
    onplay: () => void; onopenresult: (result: SearchResult) => unknown;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  /** The listening ring around the round Play button of the recording page, as on the recording cards. */
  const recordingProgress = $derived(card ? listeningProgress(card, card.duration) : { state: "none" as const, share: 0 });
  const recordingOptions = $derived<DetailsOption[]>([{ value: "marks", count: (counts.chapters ?? 0) + (counts.bookmarks ?? 0), empty: !((counts.chapters ?? 0) + (counts.bookmarks ?? 0)) }, { value: "text", count: counts.subtitles ?? 0, empty: !counts.subtitles }, { value: "about", empty: false }, { value: "note", empty: counts.note === 0 }, { value: "fx", empty: false }]);
</script>

<header class="recording-heading" bind:clientHeight={height}>
  <div class="recording-title"><span class="recording-cover" class:empty-cover={!card?.cover || $picturesOff}>{#if card?.cover && !$picturesOff}<img src={card.cover} alt="" />{/if}</span><span class="record-title" title={card?.title}>{title}</span>
    <!-- The same round Play button as on the recording cards and in the player, with its listening ring (owner request of 2026-12-29: no "Play" text). -->
    {#if hasMaterials}<UiButton class="edit-toggle" size="medium" variant="icon" active={editing} label={editing ? text("Finish editing", "Закончить правку") : text("Edit the recording", "Править запись")} aria-pressed={editing} path={iconPaths.edit} disabled={!targetId} onclick={() => panel?.setEditing(!editing)} />{/if}
    <span class="recording-play">{#if recordingProgress.state !== "none"}<svg class="listening-ring" class:done={recordingProgress.state === "listened"} viewBox="0 0 24 24" aria-hidden="true"><circle class="ring-track" cx="12" cy="12" r="11" /><circle class="ring-share" cx="12" cy="12" r="11" pathLength="100" stroke-dasharray={`${recordingProgress.share * 100} 100`} /></svg>{/if}<UiButton label={text("Play this recording", "Играть эту запись")} variant="icon" shape="circle" tone="primary" size="large" path={iconPaths.play} disabled={playDisabled} onclick={onplay} /></span></div>
  {#if hasMaterials}<div class="details-head">{#if selection && tab === "marks"}<MarkerSelectionBar {russian} count={selection.count} oncopy={() => panel?.copySelectedRows()} ondelete={() => panel?.deleteSelectedRows()} onclear={() => panel?.clearRowSelection()} />{:else}<DetailsTabsBar {russian} options={recordingOptions} value={tab} onchange={next => { if (next === tab) return; tab = next; void tick().then(() => appearAgain(document.querySelector(".reader-content > div"))); }} />{/if}<span class="details-menu" hidden={!!selection && tab === "marks"}><RecordingSearchButton {library} mediaId={targetId} {russian} onopen={onopenresult} /></span></div>{/if}
</header>

<style>
  /* One column that never grows wider than the page: a long title or the tabs must not widen the document (2026-12-29). */
  .recording-heading { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--app-space-2); margin-bottom: var(--app-space-2); }
  .recording-title { display: flex; align-items: center; gap: var(--app-space-2); min-width: 0; }
  /* The small cover of the recording page; without a picture a control surface holds its place. */
  .recording-cover { position: relative; display: block; width: 48px; height: 48px; overflow: hidden; border-radius: var(--karatala-radius-small, 6px); flex: none; }
  .recording-cover > img { width: 100%; height: 100%; object-fit: cover; }
  .recording-cover.empty-cover { background: var(--karatala-color-surface); }
  /* The ring of RecordingCard.svelte around the round Play button. */
  .recording-play { position: relative; display: inline-grid; place-items: center; flex: none; }
  .recording-play .listening-ring { position: absolute; inset: -3px; width: calc(100% + 6px); height: calc(100% + 6px); pointer-events: none; overflow: visible; }
  .recording-play .ring-track, .recording-play .ring-share { fill: none; stroke-width: 1.5; }
  .recording-play .ring-track { stroke: color-mix(in srgb, var(--karatala-color-neutral) 80%, var(--karatala-color-background)); }
  .recording-play .ring-share { stroke: var(--karatala-color-focus); stroke-linecap: round; transform: rotate(-90deg); transform-origin: 12px 12px; }
  .record-title { font-size: var(--ui-font-normal); font-weight: 600; min-width: 0; overflow-wrap: anywhere; flex: 1; }
  .recording-heading .details-head { display: flex; align-items: center; gap: var(--app-space-2); min-width: 0; }
  .recording-heading .details-menu { display: flex; flex: none; }
</style>
