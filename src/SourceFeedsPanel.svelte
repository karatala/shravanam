<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import ModalDialog from "@karatala/ui-rachana/ModalDialog.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import RecordingCover from "./RecordingCover.svelte";
  import RecordingCard from "./RecordingCard.svelte";
  import { recordingCards, recordingCardData } from "./recording-card";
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
  import { playlistTrackTitle } from "./playlist-view";
  import { readDownloadChoice } from "./download-choice";
  import { sourceBridge } from "./source-client";
  import { trashedRecordingIds } from "./recording-trash";

  let { library, active, russian, supported = true, playlistPlayback = false, ondownloadplaylist, currentMediaId = null, onrefresh, onplay, oncommand, playback, onplaybackcommand, query = "", cardView = "compact", onread, onedit, onshare }: { ondownloadplaylist?: (playlistId: string) => Promise<void>; cardView?: "compact" | "covers"; onread?: (mediaId:string,recordId?:string) => unknown; onedit?: (mediaId:string) => unknown; onshare?: (mediaId:string) => unknown; query?: string; library: Library | null; active: boolean; russian: boolean; supported?: boolean; playlistPlayback?: boolean; currentMediaId?: string | null; onrefresh: () => Promise<unknown>; onplay: (mediaId: string, playlistId?: string) => Promise<unknown>; oncommand?: (command: LibraryCommand) => Promise<unknown>; playback?: PlaybackState; onplaybackcommand?: (command: PlaybackCommand) => Promise<unknown> } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let feedState = $state.raw<FeedState>({ supported: true, operation: null, feeds: [] });
  let url = $state("");
  let subscribe = $state(false);
  let busy = $state(false);
  let failure = $state("");
  let failureRetry = $state<(() => Promise<void>)>();
  function loadViews() {
    try { return JSON.parse(localStorage.getItem("shravanam-playlist-views") ?? "{}") ?? {}; } catch { return {}; }
  }
  let views = $state<Record<string, {compact?: boolean; clean?: boolean}>>(loadViews());
  function toggleView(id: string, key: "compact" | "clean") {
    views = {...views, [id]: {...views[id], [key]: !views[id]?.[key]}};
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
  let settings = $state<{ sourceId: string; subscription: FeedSubscription } | null>(null);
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
  async function play(mediaId: string, playlistId?: string) {
    if (busy) return;
    busy = true; failure = "";
    try { const operation = playbackCardAction(playback,{mediaId},library); if (operation !== "open" && onplaybackcommand && (operation === "pause" || !playlistId || playback?.playlistQueue?.id === playlistId)) await onplaybackcommand({type:"pause",value:operation === "pause"}); else await onplay(mediaId, playlistId); }
    catch { failure = text("Cannot play this recording.", "Не удалось воспроизвести запись."); failureRetry = () => play(mediaId, playlistId); }
    finally { busy = false; }
  }
  async function recordingAction(work: () => unknown) { if (busy) return; busy = true; failure = ""; try { await work(); } catch { failure = text("Cannot open recording tools.", "Не удалось открыть инструменты записи."); failureRetry = () => recordingAction(work); } finally { busy = false; } }
  function playlistItems(ids: string[]) { return ids.filter(mediaId => !trashed.has(mediaId)); }
  function playlistTarget(ids: string[]) { const available = playlistItems(ids), current = playback?.libraryMediaId ?? currentMediaId; return current && available.includes(current) ? current : available[0]; }
  async function clipboardImport() {
    const subscribed = subscribe;
    let captured: string;
    try { captured = await navigator.clipboard.readText(); }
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

<section class="feeds" aria-label={text("Playlists", "Плейлисты")}>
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
  <div class="feed-list">
    {#each playlists as playlist (playlist.id)}
      {@const source = sources.find(source => source.value.feed?.playlistId === playlist.id)}
      {@const feed = feedState.feeds.find(feed => feed.sourceId === source?.id)}
      {@const visibleIds = playlistItems(playlist.value.mediaIds)}
      {@const targetId = playlistTarget(playlist.value.mediaIds)}
      <article>
        <div class="playlist-heading"><RecordingCover src={recordingCover(library, { mediaId: visibleIds[0] })} /><h3>{playlist.value.title}</h3></div>
        <div class="feed-meta"><span>{visibleIds.length}{feed?.total == null ? "" : ` / ${feed.total}`} {feed?.subscription.enabled ? ` · ${text("Subscribed", "Подписка")}` : ""}</span><div class="feed-actions">
          <UiButton label={text("Open playlist", "Открыть плейлист") + ": " + playlist.value.title} active={expanded === playlist.id} variant="icon" path={iconPaths.playlist} onclick={() => expanded = expanded === playlist.id ? null : playlist.id} />
          {#if oncommand}<UiButton label={text("Edit playlist", "Изменить плейлист") + ": " + playlist.value.title} active={editingPlaylist === playlist.id} variant="icon" path={iconPaths.edit} disabled={busy} onclick={() => { editingPlaylist = editingPlaylist === playlist.id ? null : playlist.id; expanded = playlist.id; }} />{/if}
          {#if source?.value.feed}<UiButton label={text("Refresh list", "Обновить список") + ": " + playlist.value.title} variant="icon" path={iconPaths.refresh} disabled={busy || importing || !supported} onclick={() => action({ type: "refresh", sourceId: source.id })} />
          <UiButton label={text("Subscription settings", "Настройки подписки") + ": " + playlist.value.title} variant="icon" path={iconPaths.settings} disabled={busy || !supported} onclick={() => settings = { sourceId: source.id, subscription: { ...source.value.feed!.subscription } }} />{/if}
          {#if targetId}<UiButton label={playbackCardAction(playback,{mediaId:targetId},library) === "pause" ? text("Pause", "Пауза") : text("Play playlist", "Воспроизвести плейлист")} variant="icon" path={iconPaths[playbackCardAction(playback,{mediaId:targetId},library) === "pause" ? "pause" : "play"]} disabled={busy || playback?.loading} onclick={() => play(targetId, playlistPlayback ? playlist.id : undefined)} />{/if}
        </div></div>
        {#if expanded === playlist.id}
          <div class="toolbar">
            <UiCheckboxButton compact label={text("Text only", "Только текст")} checked={!!views[playlist.id]?.compact} onchange={() => toggleView(playlist.id, "compact")} />
            <UiCheckboxButton compact label={text("Short titles", "Короткие названия")} checked={!!views[playlist.id]?.clean} onchange={() => toggleView(playlist.id, "clean")} />
            {#if ondownloadplaylist || window.shravanamBunHost || window.shravanamDesktopHost}<UiButton label={text("Download playlist", "Скачать плейлист")} path={iconPaths.download} variant="icon" disabled={busy || !visibleIds.length} onclick={() => downloadPlaylist(playlist.id)} />{/if}
          </div>
          {#if oncommand && editingPlaylist === playlist.id}<div class="toolbar"><UiButton label={text("Add current recording", "Добавить текущую запись")} variant="icon" path={iconPaths.plus} disabled={busy || !currentMediaId || playlist.value.mediaIds.includes(currentMediaId)} onclick={() => savePlaylist(playlist.id, [...playlist.value.mediaIds, currentMediaId!])} /></div>{/if}
          <ul>{#each visibleIds.slice(0, limits[playlist.id] ?? 20) as mediaId, idx}
            {@const original = recordingCardData(cards,library,{mediaId,title:itemTitle(mediaId)})}
            {@const data = views[playlist.id]?.clean ? {...original, title: playlistTrackTitle(original.title, playlist.value.title)} : original}
            {@const pausedAction = playbackCardAction(playback,{mediaId},library) === "pause"}
              {#snippet playlistTools()}<UiButton label={text("Move up", "Выше")} variant="icon" path={iconPaths.arrowUp} disabled={busy || idx === 0} onclick={() => movePlaylistItem(playlist.id, playlist.value.mediaIds.indexOf(mediaId), -1)} /><UiButton label={text("Move down", "Ниже")} variant="icon" path={iconPaths.arrowDown} disabled={busy || idx === visibleIds.length - 1} onclick={() => movePlaylistItem(playlist.id, playlist.value.mediaIds.indexOf(mediaId), 1)} /><UiButton label={text("Remove from playlist", "Убрать из плейлиста")} variant="icon" path={iconPaths.delete} disabled={busy} onclick={() => savePlaylist(playlist.id, playlist.value.mediaIds.filter(item => item !== mediaId))} />{/snippet}
            <li class="playlist-recording">{#if views[playlist.id]?.compact}
              <div class="playlist-text"><UiButton label={(pausedAction ? text("Pause", "Пауза") : text("Play", "Воспроизвести")) + " · " + data.title} path={iconPaths[pausedAction ? "pause" : "play"]} variant="icon" disabled={busy || playback?.loading} onclick={() => play(mediaId, playlistPlayback ? playlist.id : undefined)} /><span>{data.title}</span>{#if oncommand && editingPlaylist === playlist.id}{@render playlistTools()}{/if}</div>
            {:else}<RecordingCard actions={oncommand && editingPlaylist === playlist.id ? playlistTools : undefined} {data} view={cardView} {russian} {query} onread={onread ? (target,record) => recordingAction(() => onread!(target,record)) : undefined}
              primary={{label:(pausedAction ? text("Pause", "Пауза") : text("Play", "Воспроизвести")) + ": " + data.title,path:iconPaths[pausedAction ? "pause" : "play"],disabled:busy || playback?.loading,run:() => play(mediaId,playlistPlayback ? playlist.id : undefined)}}
              edit={onedit && data.mediaId ? {label:text("Edit recording", "Редактировать запись"),path:iconPaths.edit,disabled:busy,run:() => recordingAction(() => onedit!(data.mediaId!))} : undefined}
              share={onshare && data.mediaId ? {label:text("Share texts and links", "Поделиться текстами и ссылками"),path:iconPaths.share,disabled:busy,run:() => recordingAction(() => onshare!(data.mediaId!))} : undefined}>
            </RecordingCard>{/if}</li>
          {/each}</ul>
          <div class="toolbar">{#if visibleIds.length > (limits[playlist.id] ?? 20)}<UiButton label={text("Show more recordings", "Показать ещё записи")} text={text("More", "Ещё")} onclick={() => limits[playlist.id] = (limits[playlist.id] ?? 20) + 20} />{/if}<span class="spacer"></span>{#if feed && feed.nextOffset !== null}<UiButton label={text("Import next page", "Импортировать следующую страницу")} text={text("Load more", "Загрузить ещё")} path={iconPaths.download} disabled={busy || importing} onclick={() => action({ type: "more", sourceId: feed.sourceId })} />{/if}</div>
        {/if}
      </article>
    {/each}
  </div>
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
        {#snippet actions()}<UiCheckboxButton compact label={item.value.title} text="" checked={selectedMedia.includes(item.id)} disabled={busy} onchange={checked => selectedMedia = checked ? [...selectedMedia, item.id] : selectedMedia.filter(mediaId => mediaId !== item.id)} />{/snippet}
      </RecordingCard></li>
    {/each}</ul>
    {#if matchingMedia.length > 100}<small>{text("Use search to find other recordings.", "Используйте поиск для остальных записей.")}</small>{/if}
    <ErrorNotice message={failure} action={{label: text("Retry", "Повторить"), run: () => createForm?.requestSubmit()}} />
  </form>
  {#snippet actions()}<UiButton form="create-library-playlist" type="submit" path={iconPaths.plus} text={text("Create", "Создать")} label={text("Create playlist", "Создать плейлист")} disabled={busy || !playlistTitle.trim()} />{/snippet}
</ModalDialog>
{/if}

{#if settings}
<ModalDialog title={text("Subscription", "Подписка")} layoutKey="source-subscription" onclose={() => settings = null}>
  <div class="settings">
    <UiCheckboxButton checked={settings.subscription.enabled} label={text("Check for new videos", "Проверять новые видео")} onchange={value => settings!.subscription.enabled = value} />
    <div class="setting-row"><span>{text("Every", "Каждые")}</span><UiSelect label={text("Refresh interval", "Интервал проверки")} bind:value={settings.subscription.intervalHours}>{#each feedIntervals as hours}<option value={hours}>{hours} {text("h", "ч")}</option>{/each}</UiSelect></div>
    <SegmentedControl label={text("New videos", "Новые видео")} value={settings.subscription.autoDownload} options={[{ value: "off", label: text("List only", "Только список"), icon: "playlist" }, { value: "audio", label: text("Audio", "Аудио"), icon: "volume" }, { value: "video", label: text("Video", "Видео"), icon: "watch" }]} onchange={value => settings!.subscription.autoDownload = value} />
    {#if settings.subscription.autoDownload === "video"}<SegmentedControl label={text("Video quality", "Качество видео")} value={settings.subscription.quality} options={[480, 720, 1080].map(value => ({ value, label: `${value}p` }))} onchange={value => settings!.subscription.quality = value} />{/if}
    <div class="toolbar"><UiButton label={text("Remove source", "Удалить источник")} path={iconPaths.delete} variant="icon" disabled={busy} onclick={() => removing = settings!.sourceId} /><span class="spacer"></span><UiButton label={text("Apply subscription", "Применить подписку")} text={text("Apply", "Применить")} path={iconPaths.check} disabled={busy} onclick={async () => { const draft = settings!; await action({ type: "configure", sourceId: draft.sourceId, subscription: { ...draft.subscription, intervalHours: Number(draft.subscription.intervalHours) } }); if (!failure) settings = null; }} /></div>
  </div>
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
  .playlist-heading { display: flex; align-items: start; gap: 8px; margin-bottom: 4px; }
  .playlist-heading h3 { flex: 1; min-width: 0; }
  .empty { color: var(--ui-text-muted); font-size: 12px; }
  .feed-meta { flex-wrap: wrap; }
  .playlist-recording, .playlist-choice { display: block; }
  .playlist-recording { margin-block: 4px; background: transparent; padding: 0; }
  .playlist-text { display: flex; align-items: center; gap: 6px; padding: 4px; background: var(--ui-control-surface); border-radius: 4px; }
  .playlist-text span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  @media (max-width: 540px) { .playlist-heading { flex-direction: column; gap: 4px; } .playlist-heading h3 { width: 100%; } .playlist-heading :global(.recording-cover) { width: 56px; } }
  .feeds{min-width:0}.import,.toolbar,.feed-actions,.feed-meta{display:flex;align-items:center;gap:4px}.import :global(.ui-text-input){flex:1;min-width:0}.toolbar{flex-wrap:wrap}.status{flex:1;min-width:0;height:1.4em;font-size:11px;color:var(--ui-text-muted);overflow:hidden}.cancel-slot{display:flex;width:26px}.inactive{visibility:hidden}.spacer{flex:1}.feed-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:8px;margin:8px 0}.feed-list article{min-width:0;padding:6px;background:var(--ui-subtle-surface);border-radius:4px}h3{margin:0 0 4px;font-size:13px;font-weight:500;overflow-wrap:anywhere}.feed-actions{flex:0 0 auto}.feed-meta>span{min-width:0;overflow-wrap:anywhere}.feed-meta{justify-content:space-between;font-size:11px;color:var(--ui-text-muted)}ul{list-style:none;padding:0;margin:4px 0}li{display:flex;align-items:center;gap:6px;margin:4px 0;min-width:0}.settings{display:grid;gap:8px}.settings .setting-row{display:flex;justify-content:space-between;align-items:center;gap:8px}
</style>
