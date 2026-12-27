<script lang="ts">
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import { dateFormat, formatDatePart, formatTimePart } from "./date-format";
  import Icon from "./Icon.svelte";
  import { browserDownloadUrl } from "./download-choice";
  import { recordingFacts } from "./recording-card";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiLoading from "@karatala/ui-rachana/UiLoading.svelte";
  import type { Snippet } from "svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { loadMoreOnView } from "./load-more-on-view";
  import { historyDays, recentHistoryRows, type RecentFile, type HistoryFilter } from "./recent-history";
  import type { LibrarySort } from "./library-sort";
  import type { BrowserMediaVisit } from "./sources";
  import ErrorNotice from "./ErrorNotice.svelte";
  import RecordingCard from "./RecordingCard.svelte";
  import { groupCovers, memberView } from "./group-covers";
  import PlaylistSummaryCard from "./PlaylistSummaryCard.svelte";
  import { recordingCards, recordingCardData, type LibraryView } from "./recording-card";
  import { libraryPlaylistIndex } from "./library-playlists";
  import { playbackCardAction } from "./playback-target";
  import type { PlaybackState } from "./playback";
  import { resumeHistory, matchingFilePositions, primaryRecords } from "./library";
  import { formatTime } from "./playback";
  import { iconPaths } from "./icon-paths";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import { hiddenVisits, hideVisit, visitKey } from "./hidden-visits";
  import { expand } from "./expand-motion";
  import type { Library, LibraryRecord } from "./data/model";

  let { library, currentMediaId = null, loading = false, currentSeekEnabled = false, russian = false, onopen, ontrash, query = "", searching = false, sort = "default", cardView = "compact", playback, onplay, onread, onedit, onshare, onqueue, onopenplaylist, onplayplaylist, files, fileCard, visits, onvisit, onvisitplay, onvisitedit, historyLoading }: {
    query?: string; searching?: boolean;
    sort?: LibrarySort;
    files: RecentFile[];
    fileCard: Snippet<[RecentFile]>;
    visits: BrowserMediaVisit[];
    onvisit?: (url: string) => unknown;
    /** Opens a browser history address in the application player; Edit then opens the Editor for it. */
    onvisitplay?: (url: string) => unknown; onvisitedit?: (url: string) => unknown;
    historyLoading: boolean;
    library: Library;
    currentMediaId?: string | null;
    loading?: boolean;
    currentSeekEnabled?: boolean;
    russian?: boolean;
    onopen: (mediaId: string, time: number) => Promise<unknown> | void;
    ontrash?: (mediaId: string) => Promise<unknown> | void;
    cardView?: LibraryView; playback?: PlaybackState; onplay?: (mediaId: string) => unknown; onread?: (mediaId: string, recordId?: string) => unknown;
    onedit?: (mediaId: string) => unknown; onshare?: (mediaId: string) => unknown; onqueue?: (mediaIds: string[], afterCurrent: boolean) => Promise<unknown>;
    onopenplaylist: (id: string) => unknown; onplayplaylist: (playlistId: string, mediaId: string) => unknown;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let historyLimit = $state(50);
  let filter = $state<HistoryFilter>("all");
  $effect(() => { if (!searching) { filter = "all"; historyLimit = 50; } });
  const filters = $derived([
    { value: "all" as const, label: text("All", "Все") },
    { value: "player" as const, label: text("Player", "Плеер") },
    { value: "browser" as const, label: text("Browser", "Браузер") },
  ]);
  let sessionLimits = $state<Record<string, number>>({});
  let busy = $state(false);
  let failure = $state("");
  let failedPosition = $state<{ mediaId: string; time: number } | null>(null);
  let failedTrashId = $state("");
  let failedPlay = $state<{ mediaId: string; playlistId?: string } | null>(null);
  const cards = $derived(recordingCards(library));
  const records = $derived(primaryRecords(library));
  const positions = $derived([
    ...records.filter((record): record is Extract<LibraryRecord, { kind: "progress" }> => record.kind === "progress" && record.value.mediaId === currentMediaId),
    ...matchingFilePositions(records, currentMediaId).filter((record): record is Extract<LibraryRecord, { kind: "progress" }> => record.kind === "progress"),
  ].sort((first, second) => second.updatedAt - first.updatedAt));
  const groups = $derived(resumeHistory(library, "", currentMediaId));
  const playlists = $derived(libraryPlaylistIndex(library));
  const shownVisits = $derived(visits.filter(visit => !$hiddenVisits.includes(visitKey(visit.url, visit.playedAt))));
  let hidingVisit = $state<BrowserMediaVisit | null>(null);
  /** Canonical web address to library recording, so a browser visit of a saved recording joins its playlist card. */
  const mediaByUrl = $derived.by(() => {
    const result = new Map<string, string>();
    for (const [mediaId, facts] of recordingFacts(library)) { const url = facts.sourceUrl && browserDownloadUrl(facts.sourceUrl); if (url && !result.has(url)) result.set(url, mediaId); }
    return result;
  });
  const mediaForUrl = (url: string) => { const canonical = browserDownloadUrl(url); return canonical ? mediaByUrl.get(canonical) : undefined; };
  const history = $derived(recentHistoryRows(groups, files, shownVisits, currentMediaId, positions[0]?.updatedAt ?? 0, onvisit ? filter : "player", query, sort, russian, playlists, mediaForUrl));
  /** Day headers only make sense while the list is in time order. */
  const byDay = $derived(sort === "default" || sort === "played");
  const days = $derived(byDay ? historyDays(history.slice(0, historyLimit)) : [{ day: 0, rows: history.slice(0, historyLimit) }]);
  let openHistory = $state<string[]>([]);
  const toggleHistory = (mediaId: string) => openHistory = openHistory.includes(mediaId) ? openHistory.filter(entry => entry !== mediaId) : [...openHistory, mediaId];
  function dayLabel(day: number) {
    const today = new Date().setHours(0, 0, 0, 0);
    if (day === today) return text("Today", "Сегодня");
    if (day === new Date(today - 86400000).setHours(0, 0, 0, 0)) return text("Yesterday", "Вчера");
    return formatDatePart(day, $dateFormat, russian ? "ru" : "en");
  }
  const visitTime = (time: number, withDate = false) => [byDay && !withDate ? "" : formatDatePart(time, $dateFormat, russian ? "ru" : "en"), formatTimePart(time, $dateFormat, russian ? "ru" : "en")].filter(Boolean).join(" ");
  const recovery = $derived.by(() => {
    const target = failedTrashId, position = failedPosition, playbackTarget = failedPlay;
    return target ? { label: text("Retry", "Повторить"), run: () => trash(target, true) } : playbackTarget ? { label: text("Retry", "Повторить"), run: () => play(playbackTarget.mediaId, true, playbackTarget.playlistId) } : position ? { label: text("Retry", "Повторить"), run: () => open(position.mediaId, position.time) } : undefined;
  });
  const date = $derived({ format: (value: number) => formatDateTime(value, $dateFormat, russian ? "ru" : "en") });
  const seekDisabled = (id: string) => busy || (loading && !(id === currentMediaId && currentSeekEnabled));
  async function open(mediaId: string, time: number) {
    if (busy) return;
    busy = true; failure = ""; failedTrashId = ""; failedPlay = null;
    try { await onopen(mediaId, time); failedPosition = null; }
    catch { failedPosition = { mediaId, time }; failure = text("Cannot resume this recording.", "Не удалось продолжить запись."); }
    finally { busy = false; }
  }
  async function trash(mediaId: string, retry = false) {
    if (busy || !ontrash) return;
    busy = true; failure = ""; failedPosition = null; failedPlay = null;
    try { await ontrash(mediaId); failedTrashId = ""; }
    catch (error) { failedTrashId = mediaId; failure = text("Cannot move this recording to Trash.", "Не удалось переместить запись в корзину."); if (retry) throw error; }
    finally { busy = false; }
  }
  async function play(mediaId: string, retry = false, playlistId?: string) {
    if (!onplay && !playlistId) { const position = records.find(record => record.kind === "progress" && record.value.mediaId === mediaId); return open(mediaId, position?.kind === "progress" ? position.value.position : 0); }
    if (busy) return;
    busy = true; failure = ""; failedPosition = null; failedTrashId = "";
    try { await (playlistId ? onplayplaylist(playlistId, mediaId) : onplay?.(mediaId)); failedPlay = null; }
    catch (error) { failedPlay = { mediaId, playlistId }; failure = text("Cannot open this recording.", "Не удалось открыть запись."); if (retry) throw error; }
    finally { busy = false; }
  }
</script>

{#if hidingVisit}
  <UiModalDialog title={text("Remove from History", "Убрать из истории")} layoutKey="hide-visit" onclose={() => hidingVisit = null}>
    <p>{text(`Remove “${hidingVisit.title}” from History? The page stays in the browser.`, `Убрать «${hidingVisit.title}» из истории? Страница останется в браузере.`)}</p>
    {#snippet actions()}
      <UiButton size="medium" label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} onclick={() => hidingVisit = null} />
      <UiButton size="medium" label={text("Remove", "Убрать")} text={text("Remove", "Убрать")} tone="danger" path={iconPaths.delete} onclick={() => { if (hidingVisit) hideVisit(hidingVisit.url, hidingVisit.playedAt); hidingVisit = null; }} />
    {/snippet}
  </UiModalDialog>
{/if}

<section data-ui-owner="ResumePositions" aria-label={text("Listening history", "История прослушивания")}>
  {#if onvisit && searching}
    <div><SegmentedControl label={text("History source", "Источник истории")} value={filter} options={filters} onchange={value => { filter = value; historyLimit = 50; }} /></div>
  {/if}
  <div class="history-groups">
    {#each days as day (day.day)}
      {#if byDay && day.day}<h3 class="history-day">{dayLabel(day.day)}</h3>{/if}
      {#each day.rows as row (row.key)}
        {#if row.kind === "playlist"}
          <PlaylistSummaryCard {row} {cards} {library} view={cardView} {russian} {playback} disabled={busy || loading} onopen={onopenplaylist}
            onplay={(playlistId, mediaId) => play(mediaId, false, playlistId)} {onqueue}>
            {#snippet members()}{#each row.members as member (member.key)}{@render historyRow(member, row.title)}{/each}{/snippet}
          </PlaylistSummaryCard>
        {:else}{@render historyRow(row)}{/if}
      {/each}
    {/each}
  </div>
{#snippet historyRow(row: (typeof history)[number], playlistTitle?: string)}
      {#if row.kind === "browser"}
        {@const visit = row.visit}
        <!-- A visit of a recording that is already in the library gets the same queue, share, edit and selection actions as that recording. -->
        {@const visitMedia = mediaForUrl(visit.url)}
        <RecordingCard data={{ title: row.title, cover: visit.thumbnail, video: visit.kind === "video", listenedSeconds: 0, resources: [], sourceUrl: visit.url, mediaId: visitMedia }} view={playlistTitle === undefined ? cardView : memberView(cardView, $groupCovers)} {russian} {query} {playlistTitle} trashable={false}
          primary={onvisitplay ? { label: text("Play in Shravanam", "Слушать в Shravanam") + " · " + row.title, path: iconPaths.play, disabled: loading, run: () => onvisitplay?.(visit.url) } : { label: text("Open in browser", "Открыть в браузере") + " · " + row.title, path: iconPaths.globe, run: () => onvisit?.(visit.url) }}
          edit={visitMedia && onedit ? { label: text("Edit recording", "Редактировать запись"), path: iconPaths.edit, disabled: busy, run: () => onedit?.(visitMedia) } : onvisitedit ? { label: text("Edit recording", "Редактировать запись"), path: iconPaths.edit, disabled: loading, run: () => onvisitedit?.(visit.url) } : undefined}
          onqueue={visitMedia && onqueue ? (afterCurrent) => onqueue!([visitMedia], afterCurrent) : undefined} queueDisabled={busy || loading}
          share={visitMedia && onshare ? { label: text("Share texts and links", "Поделиться текстами и ссылками"), path: iconPaths.share, disabled: busy, run: () => onshare?.(visitMedia) } : undefined}
          swipeLeft={[{ label: text("Remove from History", "Убрать из истории"), path: iconPaths.delete, tone: "danger", fullSwipe: true, run: () => { hidingVisit = visit; } }]} swipeRight={visitMedia && onqueue ? undefined : []}
          menuActions={[{ label: text("Remove from History", "Убрать из истории"), path: iconPaths.delete, run: () => { hidingVisit = visit; } }]}>
          {#snippet details()}<small class="visit-source" title={`${text("Opened in the browser", "Открыто в браузере")} · ${date.format(visit.playedAt)}`}><Icon name="globe" size={13} />{visitTime(visit.playedAt, !!playlistTitle)}</small>{/snippet}
        </RecordingCard>
      {:else if row.kind === "file"}
        {@render fileCard(row.file)}
      {:else if row.kind === "group"}
      {@const group = row.group}
      {@const paused = playbackCardAction(playback, { mediaId: group.mediaId }, library) === "pause"}
      {@const saved = group.mediaId === currentMediaId ? positions : []}
      {@const historyCount = saved.length + group.sessions.length}
      <!-- The listening history count is a badge in the facts line of the card, like the count of a playlist. -->
      {#snippet historyBadge()}{@const historyOpen = openHistory.includes(group.mediaId)}<UiButton tone="primary" class="history-count" label={`${historyOpen ? text("Hide listening history", "Скрыть историю прослушивания") : text("Show listening history", "Показать историю прослушивания")} · ${historyCount}`} text={String(historyCount)} active={historyOpen} aria-expanded={historyOpen} onclick={() => toggleHistory(group.mediaId)} />{/snippet}
      <RecordingCard data={recordingCardData(cards, library, { mediaId: group.mediaId, title: group.title })} view={playlistTitle === undefined ? cardView : memberView(cardView, $groupCovers)} {russian} {query} {onread} {playlistTitle}
        primary={{ label: paused ? text("Pause recording", "Приостановить запись") : text("Play recording", "Слушать запись"), path: paused ? iconPaths.pause : iconPaths.play, disabled: busy || loading, run: () => play(group.mediaId) }}
        onqueue={onqueue ? (afterCurrent) => onqueue!([group.mediaId], afterCurrent) : undefined} queueDisabled={busy || loading}
        ontrash={ontrash ? () => trash(group.mediaId) : undefined} trashDisabled={busy || loading}
        edit={onedit ? { label: text("Edit recording", "Редактировать запись"), path: iconPaths.edit, disabled: busy, run: () => onedit?.(group.mediaId) } : undefined}
        share={onshare ? { label: text("Share texts and links", "Поделиться текстами и ссылками"), path: iconPaths.share, disabled: busy, run: () => onshare?.(group.mediaId) } : undefined}
        badge={historyCount ? historyBadge : undefined}>
        {#if historyCount}
          {@const historyOpen = openHistory.includes(group.mediaId)}
          {#if historyOpen}
            <div class="history-columns" transition:expand>
              {#if saved.length}
                <div>
                  <h4>{text("Saved positions", "Сохранённые позиции")} · {saved.length}</h4>
                  <ul>
                    {#each saved as position (position.id)}
                      {@const time = formatTime(position.value.position)}
                      {@const stamp = date.format(position.updatedAt)}
                      {@const completed = position.value.completed ? text(" · completed", " · завершено") : ""}
                      <li><UiButton size="medium" label={`${time} · ${stamp}${completed}`} disabled={seekDisabled(group.mediaId)} onclick={() => open(group.mediaId, position.value.position)}>
                        <span>{time}{completed}</span><small>{stamp}</small>
                      </UiButton></li>
                    {/each}
                  </ul>
                </div>
              {/if}
              {#if group.sessions.length}
                <div>
                  <h4>{text("Listening sessions", "Прослушивания")} · {group.sessions.length}</h4>
                  <ul>
                    {#each group.sessions.slice(0, sessionLimits[group.mediaId] ?? 20) as item (item.id)}
                      {@const range = `${formatTime(item.from)}–${formatTime(item.to)}`}
                      {@const stamp = date.format(item.startedAt)}
                      <li><UiButton size="medium" label={`${range} · ${stamp}`} disabled={seekDisabled(item.mediaId)} onclick={() => open(item.mediaId, item.from)}>
                        <span>{range}</span><small>{stamp}</small>
                      </UiButton></li>
                    {/each}
                  </ul>
                  {#if group.sessions.length > (sessionLimits[group.mediaId] ?? 20)}
                    <UiButton size="medium" label={text("Show more", "Показать ещё")} text={text("Show more", "Показать ещё")} onclick={() => sessionLimits[group.mediaId] = (sessionLimits[group.mediaId] ?? 20) + 20} />
                  {/if}
                </div>
              {/if}
            </div>
          {/if}
        {/if}
      </RecordingCard>
      {/if}
{/snippet}
    {#if history.length > historyLimit}{#key historyLimit}<div aria-hidden="true" use:loadMoreOnView={() => { historyLimit += 50; }}></div>{/key}{/if}
    {#if !history.length && historyLoading}<UiLoading label={text("Loading history…", "Загрузка истории…")} />{/if}
    {#if !history.length && !historyLoading}<p>{query.trim() ? text("No matching recordings.", "Записи не найдены.") : text("No playback history yet.", "История воспроизведения пока пуста.")}</p>{/if}
  <ErrorNotice message={failure} action={recovery} />
</section>

<style>
  section { min-width: 0; display: grid; gap: var(--app-space-2); }
  /* Day captions take the whole row of the card grid. */
  .history-day { grid-column: 1 / -1; margin: var(--app-space-2) 0 0; font-size: var(--ui-font-normal); font-weight: 600; color: var(--karatala-color-muted); }
  .history-day:first-child { margin-block-start: 0; }
  /* The listening history toggle is a small icon and count at the right end of the card. */
  /* Same look as the playlist count badge. */
  :global(.ui-button.history-count) { min-width: 28px; height: var(--karatala-control-small); padding: 0 var(--app-space-2); border-radius: var(--app-radius-panel); font-size: var(--ui-font-small); font-weight: 600; font-variant-numeric: tabular-nums; }
  .history-columns { margin-block-start: var(--app-space-1); }
  .history-groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: var(--app-space-2); align-items: start; }
  small, p { color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .history-columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 112px), 1fr)); gap: var(--app-space-1) var(--app-space-2); }
  h4 { margin: var(--app-space-half) 0; font: inherit; color: var(--karatala-color-muted); }
  ul { padding: 0; margin: var(--app-space-half) 0; list-style: none; display: grid; gap: var(--app-space-half); }
  li { min-width: 0; }
  li :global(.ui-button) { width: 100%; height: auto; min-height: var(--ui-control-height, 26px); flex-wrap: wrap; justify-content: space-between; gap: 0 var(--app-space-1); white-space: normal; }
  .visit-source { display: inline-flex; align-items: center; gap: var(--app-space-1); font-size: var(--ui-font-small); color: var(--karatala-color-muted); font-variant-numeric: tabular-nums; }
</style>
