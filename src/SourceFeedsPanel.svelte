<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import ModalDialog from "@karatala/ui-rachana/ModalDialog.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import RecordingCover from "./RecordingCover.svelte";
  import RecordingCard from "./RecordingCard.svelte";
  import { recordingCards, recordingCardData } from "./recording-card";
  import { recordingCover } from "./recording-cover";
  import { iconPaths } from "./icon-paths";
  import { readSourceClipboard } from "./source-clipboard";
  import { registerApplicationWriter } from "./application-writes";
  import { requestFeeds, sourceFeedFailure } from "./source-feed-client";
  import { feedAddress, feedImportCommand, sourceFeeds, type FeedCommand } from "./source-feeds";
  import { feedIntervals, type FeedSubscription } from "./source-feed-types";
  import type { FeedState } from "./source-feed-engine";
  import type { Library, LibraryRecord } from "./data/model";
  import { primaryRecords, type LibraryCommand } from "./library";
  import type { PlaybackCommand, PlaybackState } from "./playback";
  import { playbackCardAction } from "./playback-target";
  import { playlistTrackTitle } from "./playlist-view";
  import { readDownloadChoice } from "./download-choice";
  import { sourceBridge } from "./source-client";
  import { trashedRecordingIds } from "./recording-trash";

  let { library, active, russian, supported = true, playlistPlayback = false, ondownloadplaylist, onqueue, currentMediaId = null, onrefresh, onplay, oncommand, playback, onplaybackcommand, query = "", cardView = "compact", onread, onedit, onshare }: { ondownloadplaylist?: (playlistId: string) => Promise<void>; onqueue?: (mediaIds: string[], afterCurrent: boolean) => Promise<unknown>; cardView?: "compact" | "covers"; onread?: (mediaId:string,recordId?:string) => unknown; onedit?: (mediaId:string) => unknown; onshare?: (mediaId:string) => unknown; query?: string; library: Library | null; active: boolean; russian: boolean; supported?: boolean; playlistPlayback?: boolean; currentMediaId?: string | null; onrefresh: () => Promise<unknown>; onplay: (mediaId: string, playlistId?: string, time?: number) => Promise<unknown>; oncommand?: (command: LibraryCommand) => Promise<unknown>; playback?: PlaybackState; onplaybackcommand?: (command: PlaybackCommand) => Promise<unknown> } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let feedState = $state.raw<FeedState>({ supported: true, operation: null, feeds: [] });
  let url = $state("");
  let subscribe = $state(false);
  let busy = $state(false);
  let failure = $state("");
  let failureRetry = $state<(() => Promise<void>)>();
  let feedsWidth = $state(0);
  let playlistMenu: { openFromTrigger: (trigger: HTMLElement, keyboard: boolean) => boolean };
  function loadViews() {
    try { return JSON.parse(localStorage.getItem("shravanam-playlist-views") ?? "{}") ?? {}; } catch { return {}; }
  }
  let views = $state<Record<string, {compact?: boolean; clean?: boolean}>>(loadViews());
  function setView(id: string, choice: {compact?: boolean; clean?: boolean}) {
    views = {...views, [id]: {...views[id], ...choice}};
    try { localStorage.setItem("shravanam-playlist-views", JSON.stringify(views)); } catch { /* Keep the current view. */ }
  }
  async function downloadPlaylist(id: string) {
    if (busy) return;
    busy = true; failure = "";
    try {
      if (ondownloadplaylist) await ondownloadplaylist(id);
      else {
        const bridge = sourceBridge();
        if (bridge) await bridge.command({type:"queue-playlist",id,...readDownloadChoice(localStorage)});
      }
    } catch (problem) { failure = sourceFeedFailure(problem, russian); failureRetry = () => downloadPlaylist(id); }
    finally { busy = false; }
  }
  let expanded = $state<string | null>(null);
  let editingPlaylist = $state<string | null>(null);
  let limits = $state<Record<string, number>>({});
  let settings = $state<{ sourceId: string; title: string; subscription: FeedSubscription } | null>(null);
  let removing = $state<string | null>(null);
  let creating = $state(false);
  let playlistTitle = $state("");
  let selectedMedia = $state<string[]>([]);
  let mediaQuery = $state("");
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
  const playlists = $derived(records.filter((record): record is Extract<LibraryRecord,{kind:"playlist"}> => record.kind === "playlist" && (!query.trim() || `${record.value.title} ${record.value.mediaIds.map(itemTitle).join(" ")}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))));
  const matchingMedia = $derived(media.filter(record => record.value.title.toLocaleLowerCase().includes(mediaQuery.trim().toLocaleLowerCase())));
  const status = $derived(importing ? text("Importing…", "Импорт…") : "");
  const canDownload = $derived(Boolean(ondownloadplaylist || window.shravanamBunHost || window.shravanamDesktopHost));
  const narrow = $derived((feedsWidth || window.innerWidth) <= 540);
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
        failureRetry = () => action(retry);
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
  async function action(command: FeedCommand) {
    if (busy) return;
    busy = true; failure = "";
    try { await accept(await requestFeeds(command)); if (["configure", "remove"].includes(command.type)) await onrefresh(); }
    catch (error) { failure = sourceFeedFailure(error, russian); failureRetry = () => action(command); }
    finally { busy = false; }
  }
  async function importSource(event: SubmitEvent) {
    event.preventDefault();
    await importLink(url, subscribe);
  }
  export async function importLink(input: string, subscribed = false) {
    let address: string;
    try { address = feedAddress(input).url; }
    catch { url = input; failure = sourceFeedFailure("format", russian); failureRetry = () => importLink(input, subscribed); return; }
    url = address;
    failure = "";
    const existing = sources.find(source => source.value.url === address);
    if (existing?.value.feed) { expanded = existing.value.feed.playlistId; return; }
    expanded = null;
    subscribe = subscribed;
    await action(feedImportCommand(address, subscribed));
  }
  async function createPlaylist(event: SubmitEvent) {
    event.preventDefault();
    if (!oncommand || !playlistTitle.trim() || busy) return;
    const previous = new Set(playlists.map(item => item.id));
    busy = true; failure = "";
    try {
      await oncommand({ type: "save", kind: "playlist", value: { title: playlistTitle.trim(), mediaIds: media.filter(item => selectedMedia.includes(item.id)).map(item => item.id) } });
      await onrefresh();
      expanded = playlists.find(item => !previous.has(item.id))?.id ?? null;
      creating = false; playlistTitle = ""; selectedMedia = [];
    } catch { failure = text("Cannot save this playlist.", "Не удалось сохранить плейлист."); }
    finally { busy = false; }
  }
  async function play(mediaId: string, playlistId?: string, all = false) {
    if (busy) return;
    busy = true; failure = "";
    try {
      const operation = playbackCardAction(playback,{mediaId},library);
      const attachPlaylist = !!playlistId && playback?.playlistQueue?.id !== playlistId;
      if (operation !== "open" && onplaybackcommand && (!attachPlaylist || !all && operation === "pause")) await onplaybackcommand({type:"pause",value:operation === "pause"});
      else await onplay(mediaId, playlistId, attachPlaylist && operation !== "open" ? playback?.time : undefined);
    }
    catch { failure = text("Cannot play this recording.", "Не удалось воспроизвести запись."); failureRetry = () => play(mediaId, playlistId, all); }
    finally { busy = false; }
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
    const track = target.closest<HTMLElement>("[data-track-actions]");
    const mediaId = track?.dataset.trackActions;
    if (mediaId) {
      const actions = queueActions([mediaId]);
      if (track?.hasAttribute("data-compact-track")) {
        if (onedit) actions.push({ label: text("Edit recording", "Редактировать запись"), path: iconPaths.edit, disabled: busy, run: () => recordingAction(() => onedit!(mediaId)) });
        if (onshare) actions.push({ label: text("Share texts and links", "Поделиться текстами и ссылками"), path: iconPaths.share, disabled: busy, run: () => recordingAction(() => onshare!(mediaId)) });
      }
      return actions;
    }
    const id = target.closest<HTMLElement>("[data-playlist-actions]")?.dataset.playlistActions;
    const playlist = playlists.find(item => item.id === id);
    if (!playlist) return [];
    const source = sources.find(item => item.value.feed?.playlistId === playlist.id);
    const subscription = source?.value.feed?.subscription;
    const mediaIds = playlistItems(playlist.value.mediaIds);
    return [
      ...queueActions(mediaIds),
      ...(oncommand ? [{ label: editingPlaylist === playlist.id ? text("Finish editing", "Завершить правку") : text("Edit tracks", "Править список"), path: iconPaths.edit, disabled: busy, run: () => { editingPlaylist = editingPlaylist === playlist.id ? null : playlist.id; expanded = playlist.id; } }] : []),
      ...(canDownload ? [{ label: text("Download playlist", "Скачать плейлист"), path: iconPaths.download, disabled: busy || !mediaIds.length, run: () => downloadPlaylist(playlist.id) }] : []),
      ...(source && subscription ? [
        { label: text("Refresh list", "Обновить список"), path: iconPaths.refresh, disabled: busy || importing || !supported, run: () => action({ type: "refresh", sourceId: source.id }) },
        { label: text("Subscription settings", "Настройки подписки"), path: iconPaths.settings, disabled: busy || !supported, run: () => settings = { sourceId: source.id, title: playlist.value.title, subscription: { ...subscription } } },
      ] : []),
    ];
  }
  async function clipboardImport() {
    const subscribed = subscribe;
    let captured: string;
    try { captured = await readSourceClipboard(); }
    catch { failure = text("Cannot read the clipboard.", "Не удалось прочитать буфер обмена."); failureRetry = clipboardImport; return; }
    await importLink(captured, subscribed);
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

{#snippet trackMenu(mediaId: string, compact = false)}
  {#if onqueue || compact && (onedit || onshare)}<UiButton label={compact ? text("Recording actions", "Действия с записью") : text("Queue actions", "Действия с очередью")} path={iconPaths.more} variant="icon" size={24} aria-haspopup="menu" data-track-actions={mediaId} data-compact-track={compact ? "" : undefined} onclick={event => playlistMenu.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} />{/if}
{/snippet}

<section class="feeds" bind:clientWidth={feedsWidth} aria-label={text("Playlists", "Плейлисты")}>
  {#if supported}<form class="import" onsubmit={importSource}>
    <UiButton label={text("Import link from clipboard", "Импортировать ссылку из буфера")} variant="icon" path={iconPaths.link} disabled={busy || importing} onclick={clipboardImport} />
    <UiTextInput type="url" aria-label={text("Channel or playlist link", "Ссылка на канал или плейлист")} placeholder={text("Channel or playlist link", "Ссылка на канал или плейлист")} bind:value={url} required maxlength={2048} />
    <UiButton label={text("Import list", "Импортировать список")} variant="icon" path={iconPaths.upload} type="submit" disabled={busy || importing || !url.trim()} />
  </form>{/if}
  <div class="toolbar">
    {#if oncommand}<UiButton label={text("Create playlist", "Создать плейлист")} variant="icon" path={iconPaths.plus} disabled={busy} onclick={() => { creating = true; mediaQuery = ""; selectedMedia = currentMediaId ? [currentMediaId] : []; }} />{/if}
    {#if supported}<UiCheckboxButton compact checked={subscribe} label={text("Subscribe", "Подписаться")} onchange={value => subscribe = value} />{/if}
    <span class="status" role="status">{status}</span>
    <span class="cancel-slot" class:inactive={!importing}><UiButton label={text("Cancel import", "Отменить импорт")} variant="icon" path={iconPaths.close} disabled={busy || !importing} onclick={() => action({ type: "cancel" })} /></span>
    <UiHelp label={text("Sources help", "Справка об источниках")} sections={[{ title: text("Import and subscriptions", "Импорт и подписки"), text: text("Use a public YouTube channel or playlist. Import proceeds in pages of 100, up to 5000 videos per source. Cancel keeps imported pages; Load more continues the list. The same video is stored once. Import does not start playback or download media. Subscriptions refresh the list in the background when the computer player is running, or when Android allows scheduled work. Enable audio or video downloads separately for future new videos. Removing a source keeps its recordings, playlists and notes.", "Вставьте ссылку на публичный канал или плейлист YouTube. Импорт идёт страницами по 100, до 5000 видео на источник. Отмена сохраняет полученные страницы; «Загрузить ещё» продолжает список. Одно видео хранится один раз. Импорт не запускает плеер и не скачивает медиа. Подписки обновляют список в фоне, пока плеер компьютера работает или Android разрешает отложенное задание. Аудио и видео новых записей можно включить отдельно. Удаление источника сохраняет записи, плейлисты и заметки.") }]} />
  </div>
  <UiContextMenu bind:this={playlistMenu} label={text("Playlist actions", "Действия с плейлистом")} actionsFor={playlistActions} holdOnControls={false}>
  <div class="feed-list">
    {#each playlists as playlist (playlist.id)}
      {@const source = sources.find(source => source.value.feed?.playlistId === playlist.id)}
      {@const feed = feedState.feeds.find(feed => feed.sourceId === source?.id)}
      {@const visibleIds = playlistItems(playlist.value.mediaIds)}
      {@const targetId = playlistTarget(playlist.value.mediaIds)}
      {@const playlistPlaying = targetId !== undefined && (!playlistPlayback || playback?.playlistQueue?.id === playlist.id) && playbackCardAction(playback,{mediaId:targetId},library) === "pause"}
      {@const compact = views[playlist.id]?.compact ?? narrow}
      {@const clean = views[playlist.id]?.clean ?? true}
      <article class="playlist">
        <header class="playlist-header">
          <div class="playlist-heading">
            <RecordingCover src={recordingCover(library, { mediaId: visibleIds[0] })} />
            <h3>{playlist.value.title}</h3>
            {#if targetId}<div class="play-all">
              <UiButton label={playlistPlaying ? text("Pause playlist", "Пауза плейлиста") : text("Play all", "Воспроизвести всё")} variant="icon" shape="circle" tone="primary" size={36} iconSize={24} path={iconPaths[playlistPlaying ? "pause" : "play"]} disabled={busy || playback?.loading} onclick={() => play(targetId, playlistPlayback ? playlist.id : undefined, true)} />
              <span aria-hidden="true">{text("All", "Всё")}</span>
            </div>{/if}
          </div>
          <div class="feed-meta">
            <UiButton label={text("Tracks", "Записи") + ": " + playlist.value.title} text={`${text("Tracks", "Записи")} ${visibleIds.length}${feed?.total == null ? "" : ` / ${feed.total}`}`} path={iconPaths.playlist} active={expanded === playlist.id} aria-expanded={expanded === playlist.id} onclick={() => expanded = expanded === playlist.id ? null : playlist.id} />
            {#if feed?.subscription.enabled}<span>{text("Subscribed", "Подписка")}</span>{/if}
            <span class="spacer"></span>
            {#if oncommand || canDownload || source?.value.feed || onqueue && visibleIds.length}<UiButton label={text("Playlist actions", "Действия с плейлистом")} path={iconPaths.more} variant="icon" aria-haspopup="menu" data-playlist-actions={playlist.id} onclick={event => playlistMenu.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} />{/if}
          </div>
        </header>
        {#if expanded === playlist.id}
          <div class="toolbar playlist-display">
            <SegmentedControl label={text("Playlist view", "Вид плейлиста")} value={compact} options={[{ value: false, label: text("Cards", "Карточки") }, { value: true, label: text("Text only", "Текст") }]} onchange={compact => setView(playlist.id,{compact})} />
            <UiCheckboxButton compact label={text("Short titles", "Короткие названия")} checked={clean} onchange={clean => setView(playlist.id,{clean})} />
          </div>
          {#if oncommand && editingPlaylist === playlist.id}<div class="toolbar"><UiButton label={text("Add current recording", "Добавить текущую запись")} variant="icon" path={iconPaths.plus} disabled={busy || !currentMediaId || playlist.value.mediaIds.includes(currentMediaId)} onclick={() => savePlaylist(playlist.id, [...playlist.value.mediaIds, currentMediaId!])} /></div>{/if}
          <ul class="playlist-entries" class:card-grid={!compact}>{#each visibleIds.slice(0, limits[playlist.id] ?? 20) as mediaId, idx}
            {@const original = recordingCardData(cards,library,{mediaId,title:itemTitle(mediaId)})}
            {@const data = clean ? {...original, title: playlistTrackTitle(original.title, playlist.value.title)} : original}
            {@const pausedAction = playbackCardAction(playback,{mediaId},library) === "pause"}
              {#snippet playlistTools()}<UiButton label={text("Move up", "Выше")} variant="icon" path={iconPaths.arrowUp} disabled={busy || idx === 0} onclick={() => movePlaylistItem(playlist.id, playlist.value.mediaIds.indexOf(mediaId), -1)} /><UiButton label={text("Move down", "Ниже")} variant="icon" path={iconPaths.arrowDown} disabled={busy || idx === visibleIds.length - 1} onclick={() => movePlaylistItem(playlist.id, playlist.value.mediaIds.indexOf(mediaId), 1)} /><UiButton label={text("Remove from playlist", "Убрать из плейлиста")} variant="icon" path={iconPaths.delete} disabled={busy} onclick={() => savePlaylist(playlist.id, playlist.value.mediaIds.filter(item => item !== mediaId))} />{/snippet}
              {#snippet entryQueue()}{@render trackMenu(mediaId)}{/snippet}
            <li class="playlist-recording">{#if compact}
              <div class="playlist-text"><UiButton label={(pausedAction ? text("Pause", "Пауза") : text("Play", "Воспроизвести")) + " · " + data.title} path={iconPaths[pausedAction ? "pause" : "play"]} variant="icon" disabled={busy || playback?.loading} onclick={() => play(mediaId, playlistPlayback ? playlist.id : undefined)} /><span>{data.title}</span>{@render trackMenu(mediaId, true)}</div>
              {#if oncommand && editingPlaylist === playlist.id}<div class="playlist-row-tools">{@render playlistTools()}</div>{/if}
            {:else}<RecordingCard actions={oncommand && editingPlaylist === playlist.id ? playlistTools : undefined} secondary={onqueue ? entryQueue : undefined} {data} view={cardView} {russian} {query} onread={onread ? (target,record) => recordingAction(() => onread!(target,record)) : undefined}
              primary={{label:(pausedAction ? text("Pause", "Пауза") : text("Play", "Воспроизвести")) + ": " + data.title,path:iconPaths[pausedAction ? "pause" : "play"],disabled:busy || playback?.loading,run:() => play(mediaId,playlistPlayback ? playlist.id : undefined)}}
              edit={onedit && data.mediaId ? {label:text("Edit recording", "Редактировать запись"),path:iconPaths.edit,disabled:busy,run:() => recordingAction(() => onedit!(data.mediaId!))} : undefined}
              share={onshare && data.mediaId ? {label:text("Share texts and links", "Поделиться текстами и ссылками"),path:iconPaths.share,disabled:busy,run:() => recordingAction(() => onshare!(data.mediaId!))} : undefined} />{/if}</li>
          {/each}</ul>
          <div class="toolbar">{#if visibleIds.length > (limits[playlist.id] ?? 20)}<UiButton label={text("Show more recordings", "Показать ещё записи")} text={text("More", "Ещё")} onclick={() => limits[playlist.id] = (limits[playlist.id] ?? 20) + 20} />{/if}<span class="spacer"></span>{#if feed && feed.nextOffset !== null}<UiButton label={text("Import next page", "Импортировать следующую страницу")} text={text("Load more", "Загрузить ещё")} path={iconPaths.download} disabled={busy || importing} onclick={() => action({ type: "more", sourceId: feed.sourceId })} />{/if}</div>
        {/if}
      </article>
    {/each}
  </div>
  </UiContextMenu>
  {#if !playlists.length && !importing}<p class="empty">{text("Add a playlist link or create a playlist from your recordings.", "Добавьте ссылку на плейлист или создайте список из своих записей.")}</p>{/if}
  <ErrorNotice message={settings || removing || creating ? "" : failure} action={failureRetry ? {label: text("Retry", "Повторить"), run: failureRetry} : undefined} />
</section>

{#if creating}
<ModalDialog title={text("Create playlist", "Создать плейлист")} layoutKey="create-library-playlist" onclose={() => { if (!busy) creating = false; }}>
  <form bind:this={createForm} id="create-library-playlist" class="settings" onsubmit={createPlaylist}>
    <UiTextInput aria-label={text("Playlist name", "Название плейлиста")} placeholder={text("Playlist name", "Название плейлиста")} bind:value={playlistTitle} maxlength={4096} required />
    <UiTextInput type="search" aria-label={text("Find recordings", "Найти записи")} placeholder={text("Find recordings", "Найти записи")} bind:value={mediaQuery} maxlength={300} />
    <ul class="playlist-choices">{#each matchingMedia.slice(0, 100) as item (item.id)}
      <li class="playlist-choice"><RecordingCard data={recordingCardData(cards,library,{mediaId:item.id,title:item.value.title})} view={cardView} {russian} query={mediaQuery}>
        {#snippet secondary()}<UiCheckboxButton compact label={item.value.title} text="" checked={selectedMedia.includes(item.id)} disabled={busy} onchange={checked => selectedMedia = checked ? [...selectedMedia, item.id] : selectedMedia.filter(mediaId => mediaId !== item.id)} />{/snippet}
      </RecordingCard></li>
    {/each}</ul>
    {#if matchingMedia.length > 100}<small>{text("Use search to find other recordings.", "Используйте поиск для остальных записей.")}</small>{/if}
    <ErrorNotice message={failure} action={{label: text("Retry", "Повторить"), run: () => createForm?.requestSubmit()}} />
  </form>
  {#snippet actions()}<UiButton form="create-library-playlist" type="submit" path={iconPaths.plus} text={text("Create", "Создать")} label={text("Create playlist", "Создать плейлист")} disabled={busy || !playlistTitle.trim()} />{/snippet}
</ModalDialog>
{/if}

{#if settings}
<ModalDialog title={text("Playlist updates", "Обновления плейлиста")} layoutKey="source-subscription" onclose={() => { if (!busy) settings = null; }}>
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
    <UiButton label={text("Remove source", "Удалить источник")} path={iconPaths.delete} variant="icon" disabled={busy} onclick={() => removing = settings!.sourceId} /><span class="spacer"></span><UiButton label={text("Save subscription", "Сохранить подписку")} text={text("Save", "Сохранить")} path={iconPaths.check} disabled={busy} onclick={async () => { const draft = settings!; await action({ type: "configure", sourceId: draft.sourceId, subscription: { ...draft.subscription, intervalHours: Number(draft.subscription.intervalHours) } }); if (!failure) settings = null; }} />
  {/snippet}
  <ErrorNotice message={failure} action={failureRetry ? {label: text("Retry", "Повторить"), run: failureRetry} : undefined} />
</ModalDialog>
{/if}
{#if removing}
<ModalDialog title={text("Remove source?", "Удалить источник?")} layoutKey="remove-source" onclose={() => removing = null}>
  <p>{text("Recordings, playlists and notes will stay in the library.", "Записи, плейлисты и заметки останутся в библиотеке.")}</p>
  <div class="toolbar"><UiButton label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} onclick={() => removing = null} /><span class="spacer"></span><UiButton label={text("Remove source", "Удалить источник")} text={text("Remove", "Удалить")} path={iconPaths.delete} disabled={busy} onclick={async () => { await action({ type: "remove", sourceId: removing! }); if (!failure) { removing = null; settings = null; } }} /></div>
  <ErrorNotice message={failure} action={failureRetry ? {label: text("Retry", "Повторить"), run: failureRetry} : undefined} />
</ModalDialog>
{/if}

<style>
  .feeds, .playlist { min-width: 0; }
  .feed-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); align-items: start; gap: 12px; margin-block: 8px; }
  .playlist-header { display: grid; gap: 6px; padding: 8px; background: var(--ui-subtle-surface); border-radius: 6px; }
  .playlist-heading { display: flex; align-items: center; gap: 8px; --recording-cover-width: 56px; }
  .playlist-heading h3 { flex: 1; min-width: 0; }
  .play-all { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; }
  h3 { margin: 0; font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
  .empty { color: var(--ui-text-muted); font-size: 12px; }
  .import, .toolbar, .feed-meta { display: flex; align-items: center; gap: 4px; }
  .import :global(.ui-text-input) { flex: 1; min-width: 0; }
  .toolbar { flex-wrap: wrap; }
  .feed-meta { flex-wrap: wrap; color: var(--ui-text-muted); font-size: 11px; }
  .playlist-display { margin-block: 8px; gap: 6px; }
  .status { flex: 1; min-width: 0; height: 1.4em; font-size: 11px; color: var(--ui-text-muted); overflow: hidden; }
  .cancel-slot { display: flex; width: 26px; }
  .inactive { visibility: hidden; }
  .spacer { flex: 1; }
  ul { display: grid; list-style: none; padding: 0; margin: 0 0 8px; }
  .playlist-entries { gap: 4px; }
  .playlist-entries.card-grid { grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); align-items: start; gap: 8px; }
  .playlist-choices { gap: 4px; }
  li { min-width: 0; }
  .playlist-text { display: flex; align-items: center; gap: 6px; padding: 4px; background: var(--ui-subtle-surface); border-radius: 6px; }
  .playlist-text span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .playlist-row-tools { display: flex; gap: 4px; justify-content: flex-end; }
  .settings, .download-setting { display: grid; gap: 8px; }
  .settings .setting-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .subscription-source { margin: 0; overflow-wrap: anywhere; font-weight: 600; }
  .download-setting small { color: var(--ui-text-muted); }
</style>
