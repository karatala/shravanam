<script lang="ts">
  import type { LibraryView } from "./recording-card";
  import { loadMoreOnView } from "./load-more-on-view";
  import { sortLibraryItems, type LibrarySort } from "./library-sort";
  import { onMount, onDestroy, tick } from "svelte";
  import { mdiBellOffOutline, mdiBellOutline } from "@mdi/js";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import BusyButton from "./BusyButton.svelte";
  import InlineSpinner from "./InlineSpinner.svelte";
  import RecordingCover from "./RecordingCover.svelte";
  import CollectionStack from "./CollectionStack.svelte";
  import { groupCovers, memberView, openGroupList } from "./group-covers";
  import TextEditor from "./TextEditor.svelte";
  import RecordingCard from "./RecordingCard.svelte";
  import { collectionTotals, recordingCards, recordingCardData, recordingTrackTitle } from "./recording-card";
  import { formatTime } from "./playback";
  import { recordingCover } from "./recording-cover";
  import { iconPaths } from "./icon-paths";
  import { registerApplicationWriter } from "./application-writes";
  import { requestFeeds, sourceFeedFailure } from "./source-feed-client";
  import { feedAddress, feedImportCommand, sourceFeeds, type FeedCommand } from "./source-feeds";
  import { feedIntervals, type FeedSubscription } from "./source-feed-types";
  import type { FeedState } from "./source-feed-engine";
  import type { Library, LibraryRecord } from "./data/model";
  import { primaryRecords, type LibraryCommand } from "./library";
  import type { PlaybackCommand, PlaybackState } from "./playback";
  import { playbackCardAction } from "./playback-target";
  import { readDownloadChoice } from "./download-choice";
  import { sourceBridge } from "./source-client";
  import { trashedRecordingIds } from "./recording-trash";
  import TransferIcon from "./TransferIcon.svelte";
  import { recordingCardContext } from "./recording-selection";
  import { collectionTransfer } from "./download-groups";
  import { expand } from "./expand-motion";

  let { sort = "default", library, active, russian, supported = true, playlistPlayback = false, ondownloadplaylist, ondownloadsqueued, onqueue, ontrash, currentMediaId = null, onrefresh, onplay, oncommand, playback, onplaybackcommand, query = "", cardView = "text", onread, onedit, onshare }: { ontrash?: (mediaId: string) => Promise<void>; ondownloadplaylist?: (playlistId: string) => Promise<void>; ondownloadsqueued?: () => unknown; onqueue?: (mediaIds: string[], afterCurrent: boolean) => Promise<unknown>; cardView?: LibraryView; onread?: (mediaId:string,recordId?:string) => unknown; onedit?: (mediaId:string) => unknown; onshare?: (mediaId:string) => unknown; sort?: LibrarySort; query?: string; library: Library | null; active: boolean; russian: boolean; supported?: boolean; playlistPlayback?: boolean; currentMediaId?: string | null; onrefresh: () => Promise<unknown>; onplay: (mediaId: string, playlistId?: string, time?: number) => Promise<unknown>; oncommand?: (command: LibraryCommand) => Promise<unknown>; playback?: PlaybackState; onplaybackcommand?: (command: PlaybackCommand) => Promise<unknown> } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let feedState = $state.raw<FeedState>({ supported: true, operation: null, feeds: [] });
  const cardContext = recordingCardContext();
  let busy = $state(false);
  let failure = $state("");
  let failureRetry = $state<(() => Promise<void>)>();
  let playlistMenu: { openFromTrigger: (trigger: HTMLElement, keyboard: boolean) => boolean };
  async function downloadPlaylist(id: string) {
    if (busy) return;
    busy = true; failure = "";
    try {
      if (ondownloadplaylist) await ondownloadplaylist(id);
      else {
        const bridge = sourceBridge();
        if (bridge) await bridge.command({type:"queue-playlist",id,...readDownloadChoice(localStorage)});
      }
      ondownloadsqueued?.();
    } catch (problem) { failure = sourceFeedFailure(problem, russian); failureRetry = () => downloadPlaylist(id); }
    finally { busy = false; }
  }
  let expanded = $state<string | null>(null);
  let feedPanel: HTMLElement | undefined = $state();
  let editingPlaylist = $state<string | null>(null);
  let limits = $state<Record<string, number>>({});
  let settings = $state<{ sourceId: string; title: string; subscription: FeedSubscription } | null>(null);
  /** The note of a whole playlist or channel list: one untimed note record whose target is the playlist record. */
  let noteDraft = $state<{ playlistId: string; title: string; id?: string; text: string } | null>(null);
  const collectionNote = (playlistId: string) => records.find((record): record is Extract<LibraryRecord, { kind: "note" }> => record.kind === "note" && record.value.targetId === playlistId && record.value.time === null);
  function openNote(playlistId: string, title: string) { const note = collectionNote(playlistId); failure = ""; noteDraft = { playlistId, title, id: note?.id, text: note?.value.text ?? "" }; }
  async function saveNote() {
    const draft = noteDraft;
    if (!oncommand || !draft || busy) return;
    busy = true; failure = "";
    try { await oncommand({ type: "save", kind: "note", ...(draft.id ? { id: draft.id } : {}), value: { targetId: draft.playlistId, text: draft.text, time: null } }); await onrefresh(); noteDraft = null; }
    catch { failure = text("Cannot save the note. Check free space, then retry. The text stays here.", "Не удалось сохранить заметку. Проверьте свободное место и повторите. Текст остаётся здесь."); failureRetry = saveNote; }
    finally { busy = false; }
  }
  let removing = $state<string | null>(null);
  let creating = $state(false);
  let playlistTitle = $state("");
  let selectedMedia = $state<string[]>([]);
  let mediaQuery = $state("");
  let createFailure = $state("");
  let choiceLimit = $state(40);
  let choiceList = $state<HTMLDivElement>();
  let createPage: HTMLDialogElement | undefined = $state();
  let createForm = $state<HTMLFormElement>();
  let seenOperation = "";
  let polling = false;
  const importing = $derived(!!feedState.operation && ["queued", "running"].includes(feedState.operation.status));
  const sources = $derived(library ? sourceFeeds(library) : []);
  const records = $derived(library ? primaryRecords(library) : []);
  const cards = $derived(recordingCards(library));
  const trashed = $derived(trashedRecordingIds(library));
  const media = $derived(records.filter((record): record is Extract<LibraryRecord,{kind:"media"}> => record.kind === "media" && !trashed.has(record.id)));
  const itemTitles = $derived(new Map(media.map(record => [record.id,record.value.title])));
  const allPlaylists = $derived(records.filter((record): record is Extract<LibraryRecord,{kind:"playlist"}> => record.kind === "playlist"));
  const playlists = $derived(sortLibraryItems(allPlaylists.filter(record => !query.trim() || `${record.value.title} ${record.value.mediaIds.map(itemTitle).join(" ")}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())), sort, record => record.value.title, russian, record => ({updated:record.updatedAt, tracks:playlistItems(record.value.mediaIds).length})));
  const matchingMedia = $derived(media.filter(record => record.value.title.toLocaleLowerCase().includes(mediaQuery.trim().toLocaleLowerCase())));
  const status = $derived(importing ? text("Importing…", "Импорт…") : "");
  const canDownload = $derived(Boolean(ondownloadplaylist || window.shravanamBunHost || window.shravanamDesktopHost));
  function itemTitle(mediaId: string) { return itemTitles.get(mediaId) ?? ""; }
  onDestroy(registerApplicationWriter(async () => { if (busy) throw new Error(text("Wait for the source action to finish.", "Дождитесь завершения действия с источником.")); }));

  async function accept(next: FeedState) {
    feedState = next;
    const operation = next.operation;
    const identity = operation ? `${operation.id}:${operation.status}:${operation.error}` : "";
    if (identity !== seenOperation) {
      seenOperation = identity;
      if (operation?.status === "complete" || operation?.status === "cancelled" || operation?.status === "queued" && operation.offset > 0) { await onrefresh(); expanded ??= sources.find(source => source.id === operation.sourceId)?.value.feed?.playlistId ?? null; }
      if (operation?.status === "failed") {
        failure = sourceFeedFailure(operation.error, russian);
        const retry: FeedCommand = operation.sourceId ? { type: operation.offset > 0 ? "more" : "refresh", sourceId: operation.sourceId } : feedImportCommand(operation.url, operation.subscription?.enabled ?? false);
        failureRetry = async () => { await action(retry); };
      }
    }
  }
  async function poll() {
    if (!supported || polling || busy || !active || document.hidden) return;
    polling = true;
    try { await accept(await requestFeeds({ type: "state" })); }
    catch (error) { failure = sourceFeedFailure(error, russian); failureRetry = poll; }
    finally { polling = false; }
  }
  $effect(() => { if (active) void poll(); });
  onMount(() => { const timer = setInterval(() => void poll(), 1500); return () => clearInterval(timer); });
  /** Returns the failure text, or an empty text on success. A quiet call leaves showing the failure to its caller. */
  async function action(command: FeedCommand, quiet = false): Promise<string> {
    if (busy) return "";
    busy = true; failure = "";
    try { await accept(await requestFeeds(command)); if (["configure", "remove"].includes(command.type)) await onrefresh(); return ""; }
    catch (error) { const problem = sourceFeedFailure(error, russian); if (!quiet) { failure = problem; failureRetry = async () => { await action(command); }; } return problem; }
    finally { busy = false; }
  }
  export async function openPlaylist(id: string) {
    expanded = id;
    await tick();
    feedPanel?.querySelector(`[data-playlist-id="${id}"] > header`)?.scrollIntoView({ block: "start", inline: "nearest" });
  }
  /** Returns the failure text, or an empty text on success. A quiet call (the Add popup) shows the failure in the popup instead of the page. */
  export async function importLink(input: string, subscribed = false, quiet = false): Promise<string> {
    let address: string;
    try { address = feedAddress(input).url; }
    catch { const problem = sourceFeedFailure("format", russian); if (!quiet) { failure = problem; failureRetry = async () => { await importLink(input, subscribed); }; } return problem; }
    failure = "";
    const existing = sources.find(source => source.value.url === address);
    if (existing?.value.feed) { expanded = existing.value.feed.playlistId; return ""; }
    expanded = null;
    return action(feedImportCommand(address, subscribed), quiet);
  }
  export async function openCreate() {
    if (!oncommand || creating || busy) return;
    mediaQuery = ""; choiceLimit = 40; playlistTitle = ""; createFailure = "";
    selectedMedia = currentMediaId && media.some(item => item.id === currentMediaId) ? [currentMediaId] : [];
    creating = true;
    await tick();
    createPage?.showModal();
  }
  function closeCreate() {
    createPage?.close();
    creating = false;
  }
  function changeMediaQuery() {
    choiceLimit = 40;
    choiceList?.scrollTo(0, 0);
  }
  async function createPlaylist(event: SubmitEvent) {
    event.preventDefault();
    if (!oncommand || !playlistTitle.trim() || busy) return;
    const previous = new Set(allPlaylists.map(item => item.id));
    busy = true; createFailure = "";
    const selection = new Set(selectedMedia);
    try {
      await oncommand({ type: "save", kind: "playlist", value: { title: playlistTitle.trim(), mediaIds: media.filter(item => selection.has(item.id)).map(item => item.id) } });
      closeCreate();
      await onrefresh();
      const created = allPlaylists.find(item => !previous.has(item.id));
      if (created) await openPlaylist(created.id);
    } catch {
      const message = text("Cannot save this playlist.", "Не удалось сохранить плейлист.");
      if (creating) createFailure = message;
      else { failure = text("Cannot refresh playlists.", "Не удалось обновить плейлисты."); failureRetry = async () => { await onrefresh(); failure = ""; }; }
    }
    finally { busy = false; }
  }
  async function play(mediaId: string, playlistId?: string, all = false) {
    // A newer choice replaces the recording that is still opening, so Play does not wait for it.
    failure = "";
    try {
      const operation = playbackCardAction(playback,{mediaId},library);
      const attachPlaylist = !!playlistId && playback?.playlistQueue?.id !== playlistId;
      if (operation !== "open" && onplaybackcommand && (!attachPlaylist || !all && operation === "pause")) await onplaybackcommand({type:"pause",value:operation === "pause"});
      else await onplay(mediaId, playlistId, attachPlaylist && operation !== "open" ? playback?.time : undefined);
    }
    catch { failure = text("Cannot play this recording.", "Не удалось воспроизвести запись."); failureRetry = () => play(mediaId, playlistId, all); }
  }
  async function recordingAction(work: () => unknown) { if (busy) return; busy = true; failure = ""; try { await work(); } catch { failure = text("Cannot open recording tools.", "Не удалось открыть инструменты записи."); failureRetry = () => recordingAction(work); } finally { busy = false; } }
  function playlistItems(ids: string[]) { return ids.filter(mediaId => !trashed.has(mediaId)); }
  function playlistTarget(ids: string[]) { const available = playlistItems(ids), current = playback?.libraryMediaId ?? currentMediaId; return current && available.includes(current) ? current : available[0]; }
  async function queueTracks(mediaIds: string[], afterCurrent: boolean) {
    if (!onqueue || busy) return;
    busy = true; failure = "";
    try { await onqueue(mediaIds, afterCurrent); }
    catch { failure = text("Cannot add to the playback queue.", "Не удалось добавить в очередь воспроизведения."); failureRetry = () => queueTracks(mediaIds, afterCurrent); }
    finally { busy = false; }
  }
  function queueActions(mediaIds: string[]) {
    if (!onqueue || !mediaIds.length) return [];
    return [
      { label: text("Play next", "После текущей"), path: iconPaths.playlist, disabled: busy, run: () => queueTracks(mediaIds, true) },
      { label: text("Add to end of queue", "В конец очереди"), path: iconPaths.plus, disabled: busy, run: () => queueTracks(mediaIds, false) },
    ];
  }
  function playlistActions(target: Element) {
    const id = target.closest<HTMLElement>("[data-playlist-actions]")?.dataset.playlistActions;
    const playlist = playlists.find(item => item.id === id);
    if (!playlist) return [];
    const source = sources.find(item => item.value.feed?.playlistId === playlist.id);
    const subscription = source?.value.feed?.subscription;
    const mediaIds = playlistItems(playlist.value.mediaIds);
    return [
      ...queueActions(mediaIds),
      ...(oncommand ? [{ label: editingPlaylist === playlist.id ? text("Finish editing", "Завершить правку") : text("Edit tracks", "Править список"), path: iconPaths.edit, disabled: busy, run: () => { editingPlaylist = editingPlaylist === playlist.id ? null : playlist.id; expanded = playlist.id; } }] : []),
      ...(oncommand ? [{ label: collectionNote(playlist.id) ? text("Edit note", "Изменить заметку") : text("Add note", "Добавить заметку"), path: iconPaths.note, disabled: busy, run: () => openNote(playlist.id, playlist.value.title) }] : []),
      ...(canDownload ? [{ label: text("Download playlist", "Скачать плейлист"), path: iconPaths.download, disabled: busy || !mediaIds.length, run: () => downloadPlaylist(playlist.id) }] : []),
      ...(source && subscription ? [
        { label: text("Refresh list", "Обновить список"), path: iconPaths.refresh, disabled: busy || importing || !supported, run: () => action({ type: "refresh", sourceId: source.id }) },
      ] : []),
    ];
  }
  function openSubscription(sourceId: string, title: string, subscription: FeedSubscription) {
    failure = "";
    settings = { sourceId, title, subscription: { ...subscription } };
  }
  async function savePlaylist(playlistId: string, mediaIds: string[]) {
    const playlist = records.find(record => record.kind === "playlist" && record.id === playlistId);
    if (!oncommand || playlist?.kind !== "playlist" || busy) return;
    busy = true; failure = "";
    try { await oncommand({ type: "save", kind: "playlist", id: playlist.id, value: { ...playlist.value, mediaIds } }); await onrefresh(); }
    catch { failure = text("Cannot save this playlist.", "Не удалось сохранить плейлист."); failureRetry = () => savePlaylist(playlistId, mediaIds); }
    finally { busy = false; }
  }
  function movePlaylistItem(playlistId: string, idx: number, offset: number) {
    const playlist = records.find(record => record.kind === "playlist" && record.id === playlistId);
    if (playlist?.kind !== "playlist") return;
    const mediaIds = [...playlist.value.mediaIds];
    const [mediaId] = mediaIds.splice(idx, 1); mediaIds.splice(idx + offset, 0, mediaId);
    return savePlaylist(playlistId, mediaIds);
  }
</script>

<section class="feeds" bind:this={feedPanel} aria-label={text("Playlists", "Плейлисты")}>
  {#if supported && importing}<div class="toolbar feed-tools">
    <span class="status" role="status"><InlineSpinner label={status} /> {status}</span>
    {#if importing}<UiButton size="medium" label={text("Cancel import", "Отменить импорт")} variant="icon" path={iconPaths.close} disabled={busy} onclick={() => action({ type: "cancel" })} />{/if}
  </div>{/if}
  <UiContextMenu bind:this={playlistMenu} label={text("Playlist actions", "Действия с плейлистом")} actionsFor={playlistActions} holdOnControls={false}>
  <div class="feed-list">
    {#each playlists as playlist (playlist.id)}
      {@const source = sources.find(source => source.value.feed?.playlistId === playlist.id)}
      {@const feed = feedState.feeds.find(feed => feed.sourceId === source?.id)}
      {@const subscription = source?.value.feed?.subscription}
      {@const visibleIds = playlistItems(playlist.value.mediaIds)}
      {@const targetId = playlistTarget(playlist.value.mediaIds)}
      {@const totals = collectionTotals(cards, visibleIds)}
      {@const playlistTransfer = collectionTransfer(visibleIds, cards, cardContext.transfer)}
      {@const playlistPlaying = targetId !== undefined && (!playlistPlayback || playback?.playlistQueue?.id === playlist.id) && playbackCardAction(playback,{mediaId:targetId},library) === "pause"}
      {@const displayIds = editingPlaylist === playlist.id ? visibleIds : sortLibraryItems(visibleIds, sort, id => recordingTrackTitle(cards.get(id) ?? { title: itemTitle(id) }, playlist.value.title), russian)}
      <article class="playlist" class:open={expanded === playlist.id} data-playlist-id={playlist.id}>
        <!-- The count badge opens the recordings, as on playlist cards in Library, History and Authors. -->
        <CollectionStack open={expanded === playlist.id} count={visibleIds.length} ontoggle={() => expanded = expanded === playlist.id ? null : playlist.id}
          countLabel={`${expanded === playlist.id ? text("Collapse", "Свернуть") : text("Show", "Показать")} · ${feed?.total == null ? text(`${visibleIds.length} recordings`, `Записей: ${visibleIds.length}`) : text(`${visibleIds.length} of ${feed.total} recordings`, `${visibleIds.length} из ${feed.total} записей`)}`}>
        <header class="playlist-header">
          <div class="playlist-heading">
            <RecordingCover src={recordingCover(library, { mediaId: visibleIds[0] })} />
            <h3>{playlist.value.title}</h3>
            {#if targetId}<BusyButton busy={!!cardContext.opening?.(targetId)} label={text("Opening…", "Открывается…")}><UiButton size="medium" label={playlistPlaying ? text("Pause playlist", "Пауза плейлиста") : text("Play all", "Воспроизвести всё")} text={text("All", "Все")} class="play-all" tone="primary" path={iconPaths[playlistPlaying ? "pause" : "play"]} disabled={busy || cardContext.opening?.(targetId)} onclick={() => play(targetId, playlistPlayback ? playlist.id : undefined, true)} /></BusyButton>{/if}
          </div>
          <div class="feed-meta">
            <!-- Total known duration of the playlist, the same chip as on cards; a check when every recording is listened. -->
            {#if totals.duration || totals.listened}<small class="total" title={text("Total duration", "Общая длительность")}>{#if totals.listened}<svg viewBox="0 0 24 24" role="img" aria-label={text("All listened", "Всё прослушано")}><path d={iconPaths.check} /></svg>{/if}{#if totals.duration}<span>{formatTime(totals.duration)}</span>{/if}</small>{/if}
            <span class="spacer"></span>
            {#if playlistTransfer}<TransferIcon transfer={playlistTransfer} {russian} />{/if}
            {#if source && subscription}
              {@const interval = subscription.enabled ? `${subscription.intervalHours} ${text("h", "ч")}` : text("Off", "Выкл")}
              <UiButton size="medium" variant="text" filled={false} label={`${text("Subscription settings", "Настройки подписки")} · ${interval}`} text={interval}
                path={subscription.enabled ? mdiBellOutline : mdiBellOffOutline} aria-haspopup="dialog" disabled={busy || !supported} onclick={() => openSubscription(source.id, playlist.value.title, subscription)} />
            {/if}
            {#if oncommand || canDownload || source?.value.feed || onqueue && visibleIds.length}<UiButton size="medium" label={text("Playlist actions", "Действия с плейлистом")} path={iconPaths.more} variant="icon" aria-haspopup="menu" data-playlist-actions={playlist.id} onclick={event => playlistMenu.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} />{/if}
          </div>
        </header>
        </CollectionStack>
        {#if collectionNote(playlist.id)?.value.text.trim()}<button type="button" class="collection-note" title={text("Edit note", "Изменить заметку")} disabled={!oncommand || busy} onclick={() => openNote(playlist.id, playlist.value.title)}>{collectionNote(playlist.id)!.value.text}</button>{/if}
        {#if expanded === playlist.id}
          {#if oncommand && editingPlaylist === playlist.id}<div class="toolbar"><UiButton size="medium" label={text("Add current recording", "Добавить текущую запись")} variant="icon" path={iconPaths.plus} disabled={busy || !currentMediaId || playlist.value.mediaIds.includes(currentMediaId)} onclick={() => savePlaylist(playlist.id, [...playlist.value.mediaIds, currentMediaId!])} /></div>{/if}
          <ul class="playlist-entries" use:openGroupList transition:expand class:card-grid={memberView(cardView, $groupCovers) !== "text"}>{#each displayIds.slice(0, limits[playlist.id] ?? 20) as mediaId, idx (mediaId)}
            {@const data = recordingCardData(cards,library,{mediaId,title:itemTitle(mediaId)})}
            {@const pausedAction = playbackCardAction(playback,{mediaId},library) === "pause"}
            <li class="playlist-recording"><RecordingCard {data} view={memberView(cardView, $groupCovers)} playlistTitle={playlist.value.title}
              onqueue={onqueue ? afterCurrent => queueTracks([mediaId], afterCurrent) : undefined} queueDisabled={busy}
              ontrash={ontrash ? () => recordingAction(() => ontrash!(mediaId)) : undefined} trashDisabled={busy}
              menuActions={oncommand && editingPlaylist === playlist.id ? [
                {label:text("Move up", "Выше"), path:iconPaths.arrowUp, disabled:busy || idx === 0, run:() => movePlaylistItem(playlist.id, playlist.value.mediaIds.indexOf(mediaId), -1)},
                {label:text("Move down", "Ниже"), path:iconPaths.arrowDown, disabled:busy || idx === visibleIds.length - 1, run:() => movePlaylistItem(playlist.id, playlist.value.mediaIds.indexOf(mediaId), 1)},
                {label:text("Remove from playlist", "Убрать из плейлиста"), path:iconPaths.delete, disabled:busy, run:() => savePlaylist(playlist.id, playlist.value.mediaIds.filter(item => item !== mediaId))}
              ] : []} {russian} {query} onread={onread ? (target,record) => recordingAction(() => onread!(target,record)) : undefined}
              primary={{label:(pausedAction ? text("Pause", "Пауза") : text("Play", "Воспроизвести")) + ": " + data.title,path:iconPaths[pausedAction ? "pause" : "play"],disabled:busy,run:() => play(mediaId,playlistPlayback ? playlist.id : undefined)}}
              edit={onedit && data.mediaId ? {label:text("Edit recording", "Редактировать запись"),path:iconPaths.edit,disabled:busy,run:() => recordingAction(() => onedit!(data.mediaId!))} : undefined}
              share={onshare && data.mediaId ? {label:text("Share texts and links", "Поделиться текстами и ссылками"),path:iconPaths.share,disabled:busy,run:() => recordingAction(() => onshare!(data.mediaId!))} : undefined} /></li>
          {/each}</ul>
          {#if displayIds.length > (limits[playlist.id] ?? 20)}{#key limits[playlist.id]}<div aria-hidden="true" use:loadMoreOnView={() => limits[playlist.id] = (limits[playlist.id] ?? 20) + 20}></div>{/key}{/if}
          {#if feed && feed.nextOffset !== null}<div class="toolbar"><BusyButton busy={importing} label={text("Importing…", "Импорт…")}><UiButton size="medium" label={text("Import next page", "Импортировать следующую страницу")} text={text("Load more", "Загрузить ещё")} path={iconPaths.download} disabled={busy || importing} onclick={() => action({ type: "more", sourceId: feed.sourceId })} /></BusyButton></div>{/if}
        {/if}
      </article>
    {/each}
  </div>
  </UiContextMenu>
  {#if !playlists.length && !importing}<p class="empty">{text("Add a playlist link or create a playlist from your recordings.", "Добавьте ссылку на плейлист или создайте список из своих записей.")}</p>{/if}
  <ErrorNotice message={settings || removing || creating ? "" : failure} action={failureRetry ? {label: text("Retry", "Повторить"), run: failureRetry} : undefined} />
</section>

{#if creating}
  <dialog bind:this={createPage} aria-modal="true" aria-labelledby="playlist-create-title" class="app-shell create-page"
    oncancel={event => { event.preventDefault(); if (!busy) closeCreate(); }}>
    <form bind:this={createForm} class="create-form" onsubmit={createPlaylist}>
      <header class="create-header">
        <UiButton size="medium" label={text("Back to playlists", "Назад к плейлистам")} variant="icon" path={iconPaths.back} disabled={busy} onclick={closeCreate} />
        <h2 id="playlist-create-title">{text("New playlist", "Новый плейлист")}</h2>
        <UiButton size="medium" type="submit" tone="primary" path={iconPaths.plus} text={text("Create", "Создать")} label={text("Create playlist", "Создать плейлист")} disabled={busy || !playlistTitle.trim()} />
      </header>
      <div class="create-fields">
        <UiTextInput aria-label={text("Playlist name", "Название плейлиста")} placeholder={text("Playlist name", "Название плейлиста")} bind:value={playlistTitle} maxlength={4096} required disabled={busy} />
        <UiTextInput type="search" aria-label={text("Find recordings", "Найти записи")} placeholder={text("Find recordings", "Найти записи")} bind:value={mediaQuery} oninput={changeMediaQuery} onkeydown={event => { if (event.key === "Enter" && !event.isComposing) event.preventDefault(); }} maxlength={300} />
      </div>
      <div class="create-list" bind:this={choiceList}>
        <ul class="playlist-choices">{#each matchingMedia.slice(0, choiceLimit) as item (item.id)}
          <li><RecordingCard data={recordingCardData(cards,library,{mediaId:item.id,title:item.value.title})} view="text" {russian} query={mediaQuery}>
            {#snippet selection()}<UiCheckboxButton compact label={item.value.title} text="" checked={selectedMedia.includes(item.id)} disabled={busy} onchange={checked => selectedMedia = checked ? [...selectedMedia, item.id] : selectedMedia.filter(mediaId => mediaId !== item.id)} />{/snippet}
          </RecordingCard></li>
        {/each}</ul>
        {#if matchingMedia.length > choiceLimit}{#key choiceLimit}<div aria-hidden="true" use:loadMoreOnView={() => choiceLimit += 40}></div>{/key}{/if}
        {#if !matchingMedia.length}<p class="empty">{text("No recordings match.", "Записи не найдены.")}</p>{/if}
      </div>
      <ErrorNotice message={createFailure} action={{label: text("Retry", "Повторить"), run: () => createForm?.requestSubmit()}} />
    </form>
  </dialog>
{/if}

{#if settings}
<UiModalDialog title={text("Playlist updates", "Обновления плейлиста")} layoutKey="source-subscription" onclose={() => { if (!busy) settings = null; }}>
  <div class="settings">
    <p class="subscription-source">{settings.title}</p>
    <UiCheckboxButton checked={settings.subscription.enabled} label={text("Check for new videos automatically", "Искать новые видео автоматически")} disabled={busy} onchange={value => settings!.subscription.enabled = value} />
    <div class="setting-row"><span>{text("Check every", "Проверять каждые")}</span><UiSelect label={text("Update interval", "Интервал обновления")} bind:value={settings.subscription.intervalHours} disabled={busy || !settings.subscription.enabled}>{#each feedIntervals as hours}<option value={hours}>{hours} {text("h", "ч")}</option>{/each}</UiSelect></div>
    <div class="download-setting">
      <span>{text("When a new video appears", "Когда появится новое видео")}</span>
      <SegmentedControl label={text("When a new video appears", "Когда появится новое видео")} disabled={busy || !settings.subscription.enabled} value={settings.subscription.autoDownload} options={[{ value: "off", label: text("Add only", "Только добавить") }, { value: "audio", label: text("Audio", "Аудио"), icon: "volume", title: text("Download audio", "Скачать аудио") }, { value: "video", label: text("Video", "Видео"), icon: "watch", title: text("Download video", "Скачать видео") }]} onchange={value => settings!.subscription.autoDownload = value} />
      {#if settings.subscription.autoDownload === "video"}<SegmentedControl label={text("Video quality", "Качество видео")} disabled={busy || !settings.subscription.enabled} value={settings.subscription.quality} options={[480, 720, 1080].map(value => ({ value, label: `${value}p` }))} onchange={value => settings!.subscription.quality = value} />{/if}
      <small>{text("Audio and Video add the new item and queue a download.", "Аудио и Видео добавляют новую запись и ставят скачивание в очередь.")}</small>
    </div>
  </div>
  {#snippet actions()}
    <UiButton size="medium" label={text("Remove source", "Удалить источник")} path={iconPaths.delete} variant="icon" disabled={busy} onclick={() => removing = settings!.sourceId} /><span class="spacer"></span><UiButton size="medium" label={text("Save subscription", "Сохранить подписку")} text={text("Save", "Сохранить")} path={iconPaths.check} disabled={busy} onclick={async () => { const draft = settings!; await action({ type: "configure", sourceId: draft.sourceId, subscription: { ...draft.subscription, intervalHours: Number(draft.subscription.intervalHours) } }); if (!failure) settings = null; }} />
  {/snippet}
  <ErrorNotice message={failure} action={failureRetry ? {label: text("Retry", "Повторить"), run: failureRetry} : undefined} />
</UiModalDialog>
{/if}
{#if noteDraft}
<UiModalDialog title={text("Playlist note", "Заметка плейлиста")} layoutKey="collection-note" onclose={() => { if (!busy) noteDraft = null; }}>
  <p class="subscription-source">{noteDraft.title}</p>
  <TextEditor language="markdown" label={text("Note", "Заметка")} placeholder={text("Note about this playlist or channel", "Заметка о плейлисте или канале")} maxLength={1000000} rows={8} bind:value={noteDraft.text} />
  {#snippet actions()}
    <UiButton size="medium" label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={busy} onclick={() => noteDraft = null} /><span class="spacer"></span><BusyButton busy={busy} label={text("Saving note…", "Сохранение заметки…")}><UiButton size="medium" label={text("Save note", "Сохранить заметку")} text={text("Save", "Сохранить")} path={iconPaths.check} disabled={busy} onclick={saveNote} /></BusyButton>
  {/snippet}
  <ErrorNotice message={failure} action={failureRetry ? {label: text("Retry", "Повторить"), run: failureRetry} : undefined} />
</UiModalDialog>
{/if}
{#if removing}
<UiModalDialog title={text("Remove source?", "Удалить источник?")} layoutKey="remove-source" onclose={() => removing = null}>
  <p>{text("Recordings, playlists and notes will stay in the library.", "Записи, плейлисты и заметки останутся в библиотеке.")}</p>
  <div class="toolbar"><UiButton size="medium" label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} onclick={() => removing = null} /><span class="spacer"></span><UiButton size="medium" label={text("Remove source", "Удалить источник")} text={text("Remove", "Удалить")} path={iconPaths.delete} disabled={busy} onclick={async () => { await action({ type: "remove", sourceId: removing! }); if (!failure) { removing = null; settings = null; } }} /></div>
  <ErrorNotice message={failure} action={failureRetry ? {label: text("Retry", "Повторить"), run: failureRetry} : undefined} />
</UiModalDialog>
{/if}

<style>
  .feeds, .playlist { min-width: 0; }
  /* An open playlist keeps its header and its recordings on one darker panel, so they read as one block. */
  .playlist.open { padding: var(--app-space-2); border-radius: var(--app-radius-panel); background: color-mix(in srgb, var(--karatala-color-focus) 30%, var(--karatala-color-background)); }
  .playlist.open .playlist-entries { margin-block-end: 0; }
  .playlist.open > .toolbar { margin-block-start: var(--app-space-2); }
  .feed-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); align-items: start; gap: var(--app-space-3); margin-block-end: var(--app-space-2); }
  /* The playlist note: a short muted preview under the header that opens the note editor. */
  .collection-note { display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; margin: var(--app-space-1) var(--app-space-2) 0; padding: 0; border: none; background: none; color: var(--karatala-color-muted); font: inherit; font-size: var(--ui-font-normal); text-align: start; white-space: pre-wrap; overflow-wrap: anywhere; cursor: pointer; }
  .collection-note:disabled { cursor: default; }
  .playlist-header { display: grid; gap: var(--app-space-2); padding: var(--app-space-2); background: var(--karatala-color-surface); border-radius: var(--app-radius-panel); scroll-margin-top: calc(var(--app-safe-top) + var(--app-nav-height) + 34px); }
  .playlist-heading { display: flex; align-items: center; gap: var(--app-space-2); --recording-cover-width: 56px; }
  .playlist-heading h3 { flex: 1; min-width: 0; }
  .playlist-heading :global(.play-all) { flex-shrink: 0; gap: var(--app-space-1); padding-inline: var(--app-space-2); border-radius: 999px; }
  h3 { margin: 0; font-size: var(--ui-font-normal); font-weight: 600; overflow-wrap: anywhere; }
  .empty { color: var(--karatala-color-muted); font-size: var(--ui-font-normal); }
  .toolbar, .feed-meta { display: flex; align-items: center; gap: var(--app-space-1); }
  .feed-tools { min-height: var(--ui-tab-button-height); }
  .toolbar { flex-wrap: wrap; }
  .feed-meta { flex-wrap: wrap; color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .status { flex: 1; min-width: 0; height: 16px; line-height: 16px; font-size: var(--ui-font-small); color: var(--karatala-color-muted); overflow: hidden; }
  .spacer { flex: 1; }
  .total { display: inline-flex; align-items: center; gap: var(--app-space-half); padding: 1px var(--app-space-2); border-radius: var(--app-radius-panel); background: color-mix(in srgb, var(--karatala-color-focus) 22%, transparent); color: var(--karatala-color-text); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .total svg { width: 14px; height: 14px; margin-inline-start: -4px; fill: currentColor; }
  /* An open playlist is flat, so the count badge sits inside the header corner; keep the menu clear of it. */
  .playlist.open .feed-meta { padding-inline-end: calc(var(--karatala-control-small) + var(--app-space-3)); }
  ul { display: grid; list-style: none; padding: 0; margin: 0 0 var(--app-space-2); }
  .playlist-entries { gap: var(--app-space-1); margin-block-start: var(--app-space-2); }
  .playlist-entries.card-grid { grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); align-items: start; gap: var(--app-space-2); }
  .playlist-choices { gap: var(--app-space-1); }
  .create-page { position: fixed; inset: 0; width: 100%; max-width: none; height: var(--app-viewport-height, 100dvh); max-height: none; margin: 0; padding: 0; border: 0; overflow: hidden; color: var(--karatala-color-text); background: var(--karatala-color-background); }
  .create-page::backdrop { background: var(--karatala-color-background); }
  .create-form { display: grid; grid-template-rows: auto auto minmax(0, 1fr); gap: var(--app-space-2); height: 100%; width: min(100%, 720px); margin-inline: auto; padding: max(var(--app-space-2), var(--app-safe-top)) max(var(--app-space-2), var(--app-safe-right)) max(var(--app-space-2), var(--app-safe-bottom)) max(var(--app-space-2), var(--app-safe-left)); box-sizing: border-box; }
  .create-header { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--app-space-2); }
  .create-header h2 { margin: 0; font-size: var(--ui-font-normal); font-weight: 600; }
  .create-fields { display: grid; gap: var(--app-space-2); min-width: 0; }
  .create-list { min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
  li { min-width: 0; }
  .settings, .download-setting { display: grid; gap: var(--app-space-2); }
  .settings .setting-row { display: flex; justify-content: space-between; align-items: center; gap: var(--app-space-2); }
  .subscription-source { margin: 0; overflow-wrap: anywhere; font-weight: 600; }
  .download-setting small { color: var(--karatala-color-muted); }
</style>
