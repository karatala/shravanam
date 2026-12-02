<script lang="ts">
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiSwipeAction from "@karatala/ui-rachana/UiSwipeAction.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import QueueItemMenu from "./QueueItemMenu.svelte";
  import RecordingCard from "./RecordingCard.svelte";
  import { recordingCards, recordingCardData } from "./recording-card";
  import { playbackCardAction } from "./playback-target";
  import type { PlaybackState } from "./playback";
  import { resumeHistory, matchingFilePositions, primaryRecords } from "./library";
  import { formatTime } from "./playback";
  import { iconPaths } from "./icon-paths";
  import type { Library, LibraryRecord } from "./data/model";

  let { library, currentMediaId = null, loading = false, currentSeekEnabled = false, russian = false, onopen, ontrash, query = "", cardView = "compact", playback, onplay, onread, onedit, onshare, onqueue }: {
    query?: string;
    library: Library;
    currentMediaId?: string | null;
    loading?: boolean;
    currentSeekEnabled?: boolean;
    russian?: boolean;
    onopen: (mediaId: string, time: number) => Promise<unknown> | void;
    ontrash?: (mediaId: string) => Promise<unknown> | void;
    cardView?: "compact" | "covers"; playback?: PlaybackState; onplay?: (mediaId: string) => unknown; onread?: (mediaId: string, recordId?: string) => unknown; onedit?: (mediaId: string) => unknown; onshare?: (mediaId: string) => unknown; onqueue?: (mediaIds: string[], afterCurrent: boolean) => Promise<unknown>;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let historyLimit = $state(50);
  let sessionLimits = $state<Record<string, number>>({});
  let busy = $state(false);
  let failure = $state("");
  let failedPosition = $state<{ mediaId: string; time: number } | null>(null);
  let failedTrashId = $state("");
  let failedPlayId = $state("");
  const cards = $derived(recordingCards(library));
  const records = $derived(primaryRecords(library));
  const positions = $derived([
    ...records.filter((record): record is Extract<LibraryRecord, { kind: "progress" }> => record.kind === "progress" && record.value.mediaId === currentMediaId),
    ...matchingFilePositions(records, currentMediaId).filter((record): record is Extract<LibraryRecord, { kind: "progress" }> => record.kind === "progress"),
  ].sort((first, second) => second.updatedAt - first.updatedAt));
  const history = $derived(resumeHistory(library, query, currentMediaId));
  const recovery = $derived.by(() => {
    const target = failedTrashId, position = failedPosition, playId = failedPlayId;
    return target ? { label: text("Retry", "Повторить"), run: () => trash(target, true) } : playId ? { label: text("Retry", "Повторить"), run: () => play(playId, true) } : position ? { label: text("Retry", "Повторить"), run: () => open(position.mediaId, position.time) } : undefined;
  });
  const positionLabel = (record: Extract<LibraryRecord, { kind: "progress" }>) => `${formatTime(record.value.position)} · ${new Date(record.updatedAt).toLocaleString(russian ? "ru" : "en")}${record.value.completed ? text(" · completed", " · завершено") : ""}`;
  const seekDisabled = (id: string) => busy || (loading && !(id === currentMediaId && currentSeekEnabled));
  async function open(mediaId: string, time: number) {
    if (busy) return;
    busy = true; failure = ""; failedTrashId = ""; failedPlayId = "";
    try { await onopen(mediaId, time); failedPosition = null; }
    catch { failedPosition = { mediaId, time }; failure = text("Cannot resume this recording.", "Не удалось продолжить запись."); }
    finally { busy = false; }
  }
  async function trash(mediaId: string, retry = false) {
    if (busy || !ontrash) return;
    busy = true; failure = ""; failedPosition = null; failedPlayId = "";
    try { await ontrash(mediaId); failedTrashId = ""; }
    catch (error) { failedTrashId = mediaId; failure = text("Cannot move this recording to Trash.", "Не удалось переместить запись в корзину."); if (retry) throw error; }
    finally { busy = false; }
  }
  async function play(mediaId: string, retry = false) {
    if (!onplay) { const position = records.find(record => record.kind === "progress" && record.value.mediaId === mediaId); return open(mediaId, position?.kind === "progress" ? position.value.position : 0); }
    if (busy) return;
    busy = true; failure = ""; failedPosition = null; failedTrashId = "";
    try { await onplay(mediaId); failedPlayId = ""; }
    catch (error) { failedPlayId = mediaId; failure = text("Cannot open this recording.", "Не удалось открыть запись."); if (retry) throw error; }
    finally { busy = false; }
  }
</script>

<section data-ui-owner="ResumePositions" aria-label={text("Listening history", "История прослушивания")}>
    <div class="history-groups">{#each history.slice(0, historyLimit) as group (group.mediaId)}{@const paused = playbackCardAction(playback, { mediaId: group.mediaId }, library) === "pause"}<UiSwipeAction label={group.title} removeLabel={text("Move to Trash", "В корзину")} path={iconPaths.delete} disabled={!ontrash || busy || loading} onremove={() => trash(group.mediaId)}>
      <RecordingCard data={recordingCardData(cards, library, { mediaId: group.mediaId, title: group.title })} view={cardView} {russian} {query} {onread}
        primary={{ label: paused ? text("Pause recording", "Приостановить запись") : text("Play recording", "Слушать запись"), path: paused ? iconPaths.pause : iconPaths.play, disabled: busy || loading, run: () => play(group.mediaId) }}
        edit={onedit ? { label: text("Edit recording", "Редактировать запись"), path: iconPaths.edit, disabled: busy, run: () => onedit?.(group.mediaId) } : undefined}
        share={onshare ? { label: text("Share texts and links", "Поделиться текстами и ссылками"), path: iconPaths.share, disabled: busy, run: () => onshare?.(group.mediaId) } : undefined}>
      {#snippet secondary()}{#if onqueue}<QueueItemMenu mediaIds={[group.mediaId]} {russian} disabled={busy || loading} {onqueue} />{/if}{/snippet}
      {#if group.mediaId === currentMediaId && positions.length}<details><summary>{text("Saved positions", "Сохранённые позиции")} · {positions.length}</summary><ul>{#each positions as position (position.id)}<li><UiButton label={positionLabel(position)} text={positionLabel(position)} path={iconPaths.clock} style="height:auto;white-space:normal" disabled={seekDisabled(group.mediaId)} onclick={() => open(group.mediaId, position.value.position)} /></li>{/each}</ul></details>{/if}
      {#if group.sessions.length}<details><summary>{text("Listening history", "История прослушивания")} · {group.sessions.length}</summary>
      <ul>{#each group.sessions.slice(0, sessionLimits[group.mediaId] ?? 20) as item (item.id)}<li><UiButton style="height:auto;white-space:normal" label={`${formatTime(item.from)} - ${formatTime(item.to)} · ${new Date(item.startedAt).toLocaleDateString(russian ? "ru" : "en")}`} disabled={seekDisabled(item.mediaId)} onclick={() => open(item.mediaId, item.from)}>{formatTime(item.from)} - {formatTime(item.to)}<small> · {new Date(item.startedAt).toLocaleDateString(russian ? "ru" : "en")}</small></UiButton></li>{/each}</ul>
      {#if group.sessions.length > (sessionLimits[group.mediaId] ?? 20)}<UiButton label={text("Show more", "Показать ещё")} text={text("Show more", "Показать ещё")} onclick={() => sessionLimits[group.mediaId] = (sessionLimits[group.mediaId] ?? 20) + 20} />{/if}
    </details>{/if}</RecordingCard></UiSwipeAction>{/each}</div>
    {#if history.length > historyLimit}<UiButton label={text("Show more", "Показать ещё")} text={text("Show more", "Показать ещё")} onclick={() => { historyLimit += 50; }} />{/if}
    {#if query.trim() && !history.length}<p>{text("No matching recordings.", "Записи не найдены.")}</p>{/if}
  <ErrorNotice message={failure} action={recovery} />
</section>

<style>
  section { min-width: 0; display: grid; gap: 6px; }
  details { min-width: 0; margin-top: 6px; }
  summary { padding: 4px 0; cursor: pointer; font-size: 12px; overflow-wrap: anywhere; }
  .history-groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 8px; align-items: start; }
  small, p { color: var(--ui-text-muted); font-size: 10px; }
  ul { padding: 0; margin: 4px 0; list-style: none; display: grid; gap: 4px; }
  li { min-width: 0; display: flex; }
</style>
