<script lang="ts">
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import RecordingCover from "./RecordingCover.svelte";
  import { recordingCover } from "./recording-cover";
  import { groupedHistory, matchingFilePositions, primaryRecords } from "./library";
  import { formatTime } from "./playback";
  import { iconPaths } from "./icon-paths";
  import type { Library, LibraryRecord } from "./data/model";

  let { library, currentMediaId = null, loading = false, russian = false, onopen }: {
    library: Library;
    currentMediaId?: string | null;
    loading?: boolean;
    russian?: boolean;
    onopen: (mediaId: string, time: number) => Promise<unknown> | void;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let query = $state("");
  let historyLimit = $state(50);
  let sessionLimits = $state<Record<string, number>>({});
  let busy = $state(false);
  let failure = $state("");
  let failedPosition = $state<{ mediaId: string; time: number } | null>(null);
  const records = $derived(primaryRecords(library));
  const positions = $derived([
    ...records.filter((record): record is Extract<LibraryRecord, { kind: "progress" }> => record.kind === "progress" && record.value.mediaId === currentMediaId),
    ...matchingFilePositions(records, currentMediaId).filter((record): record is Extract<LibraryRecord, { kind: "progress" }> => record.kind === "progress"),
  ].sort((first, second) => second.updatedAt - first.updatedAt));
  const history = $derived(groupedHistory(library, query));
  const hasHistory = $derived(records.some(record => record.kind === "history"));
  const positionLabel = (record: Extract<LibraryRecord, { kind: "progress" }>) => `${formatTime(record.value.position)} · ${new Date(record.updatedAt).toLocaleString(russian ? "ru" : "en")}${record.value.completed ? text(" · completed", " · завершено") : ""}`;
  async function open(mediaId: string, time: number) {
    if (busy) return;
    busy = true; failure = "";
    try { await onopen(mediaId, time); failedPosition = null; }
    catch { failedPosition = { mediaId, time }; failure = text("Cannot resume this recording.", "Не удалось продолжить запись."); }
    finally { busy = false; }
  }
</script>

<section data-ui-owner="ResumePositions" aria-label={text("Listening history", "История прослушивания")}>
  {#if currentMediaId && positions.length}<details class="resume">
    <summary>{text("Resume listening", "Продолжить прослушивание")}</summary>
    <ul>{#each positions as position (position.id)}<li><UiButton label={positionLabel(position)} text={positionLabel(position)} path={iconPaths.clock} style="height:auto;white-space:normal" disabled={busy || loading} onclick={() => open(currentMediaId!, position.value.position)} /></li>{/each}</ul>
  </details>{/if}
  {#if hasHistory}
    <UiTextInput path={iconPaths.search} type="search" aria-label={text("Search listening history", "Поиск по истории прослушивания")} placeholder={text("Search history", "Поиск по истории")} bind:value={query} oninput={() => { historyLimit = 50; }} />
    <div class="history-groups">{#each history.slice(0, historyLimit) as group (group.mediaId)}<details>
      <summary><span class="history-heading"><RecordingCover src={recordingCover(library, { mediaId: group.mediaId })} /><span>{group.title}</span></span>{#if group.listenedSeconds >= 60}<small>~{Math.max(1, Math.round(group.listenedSeconds / 60))} {text("min listened", "мин прослушано")}</small>{/if}</summary>
      <ul>{#each group.sessions.slice(0, sessionLimits[group.mediaId] ?? 20) as item (item.id)}<li><UiButton style="height:auto;white-space:normal" label={`${formatTime(item.from)} - ${formatTime(item.to)} · ${new Date(item.startedAt).toLocaleDateString(russian ? "ru" : "en")}`} disabled={busy || loading} onclick={() => open(item.mediaId, item.from)}>{formatTime(item.from)} - {formatTime(item.to)}<small> · {new Date(item.startedAt).toLocaleDateString(russian ? "ru" : "en")}</small></UiButton></li>{/each}</ul>
      {#if group.sessions.length > (sessionLimits[group.mediaId] ?? 20)}<UiButton label={text("Show more", "Показать ещё")} text={text("Show more", "Показать ещё")} onclick={() => sessionLimits[group.mediaId] = (sessionLimits[group.mediaId] ?? 20) + 20} />{/if}
    </details>{/each}</div>
    {#if history.length > historyLimit}<UiButton label={text("Show more", "Показать ещё")} text={text("Show more", "Показать ещё")} onclick={() => { historyLimit += 50; }} />{/if}
    {#if !history.length}<p>{text("No matching recordings.", "Записи не найдены.")}</p>{/if}
  {/if}
  <ErrorNotice message={failure} action={failedPosition ? { label: text("Retry", "Повторить"), run: () => open(failedPosition!.mediaId, failedPosition!.time) } : undefined} />
</section>

<style>
  section { min-width: 0; display: grid; gap: 6px; }
  details { min-width: 0; margin-top: 6px; }
  summary { padding: 4px 0; cursor: pointer; font-size: 12px; overflow-wrap: anywhere; }
  .history-heading { display: inline-flex; vertical-align: top; align-items: start; gap: 8px; max-width: calc(100% - 20px); }
  .history-heading > span { min-width: 0; overflow-wrap: anywhere; }
  summary > small { display: block; margin-top: 4px; }
  small, p { color: var(--ui-text-muted); font-size: 10px; }
  ul { padding: 0; margin: 4px 0; list-style: none; display: grid; gap: 4px; }
  li { min-width: 0; display: flex; }
  @media (max-width: 540px) { .history-heading :global(.recording-cover) { width: 56px; } }
</style>
