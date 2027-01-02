<script lang="ts">
  import { localization } from "./localization";
  import type { LibraryView } from "./recording-card";
  import { sortLibraryItems, type LibrarySort } from "./library-sort";
  import PageLoading from "./PageLoading.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { downloadFactsLabel } from "./download-facts";
  import RecordingCard from "./RecordingCard.svelte";
  import { recordingCards, recordingCardData, type RecordingCardAction } from "./recording-card";
  import type { Library } from "./data/model";
  import { iconPaths } from "./icon-paths";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { requestLibrary } from "./library-client";
  import { browserDownloadUrl, type DownloadChoice } from "./download-choice";
  import { downloadTransfer, type TransferItem } from "./recording-transfer";
  import { playbackCardAction } from "./playback-target";
  import { onMount, untrack } from "svelte";
  import { androidPlayer, type AndroidDownload, type AndroidDownloadsState, type AndroidDownloadCommand } from "./android-player";
  import type { PlaybackCommand, PlaybackState } from "./playback";
  import { downloadFailureText, downloadIssue, groupDownloads, removableDownloads, runningDownload, runningDownloadsFirst, validDownloadCommand } from "./offline-downloads";
  import TransferQueuePanel from "./TransferQueuePanel.svelte";
  import DownloadGroupHead from "./DownloadGroupHead.svelte";
  import { previewDownloads, previewTransfer } from "./downloads-preview";
  import { backgroundWork, backgroundWorkAvailable, onBackgroundWorkChanged, type BackgroundWorkState } from "./background-client";
  import { canonicalTransferUrl, transferQueueBounds, type TransferJob, type TransferUserCommand } from "./transfer-queue";
  import DownloadGroupCard from "./DownloadGroupCard.svelte";
  import { downloadWork, groupDownloadRows, isDownloadGroup, mediaByAddress, type DownloadProgress } from "./download-groups";
  import { libraryPlaylistIndex } from "./library-playlists";
  import { trashedRecordingIds } from "./recording-trash";
  import type { FileAction, TrashedFile } from "./storage-policy";

  let { preview = false, sort = "default", sourceUrl, active, onplay, library = null, playback, onplaybackcommand, query = "", cardView = "compact", onread, onedit, onshare, onqueue, onlibraryrefresh, onplayplaylist, onopenplaylist, onsettings }: { onsettings?: () => unknown; onplayplaylist?: (playlistId: string, mediaId: string) => unknown; onopenplaylist?: (playlistId: string) => unknown; preview?: boolean; onqueue?: (mediaIds: string[], afterCurrent: boolean) => Promise<unknown>; onlibraryrefresh?: () => Promise<unknown>; sort?: LibrarySort; query?: string; library?: Library | null; sourceUrl: string; active: boolean; onplay: (state: PlaybackState) => void; playback?: PlaybackState; onplaybackcommand?: (command: PlaybackCommand) => Promise<unknown>; cardView?: LibraryView; onread?: (mediaId: string, recordId?: string) => unknown; onedit?: (mediaId: string) => unknown; onshare?: (mediaId: string) => unknown } = $props();
  const cards = $derived(recordingCards(library));
  const mediaFor = $derived(mediaByAddress(cards));
  const memberships = $derived(library ? libraryPlaylistIndex(library).memberships : undefined);
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  let registeredIds = "";
  let registering = $state(false);
  $effect(() => {
    if (!onlibraryrefresh || registering) return;
    const readyIds = downloads.items.filter(item => item.status === "ready").map(item => item.id).join(",");
    if (!readyIds || readyIds === registeredIds) return;
    registering = true;
    void requestLibrary({type:"register-offline-recordings"}).then(onlibraryrefresh).then(() => { registeredIds = readyIds; }).catch(problem => {
      registeredIds = readyIds;
      error = text("Cannot link offline recordings to Library.", "Не удалось связать скачанные записи с библиотекой.");
      failureRetry = async () => { await requestLibrary({type:"register-offline-recordings"}); await onlibraryrefresh?.(); error = ""; };
      console.error(problem);
    }).finally(() => { registering = false; });
  });
  let downloads = $state.raw<AndroidDownloadsState>({ items: [], activeId: null });
  let pending = $state(false);
  let managementWidth = $state(0);
  const compactManagement = $derived(managementWidth > 0 && managementWidth < 290);
  let error = $state("");
  let failureRetry = $state<() => Promise<void>>();
  let loaded = $state(false);
  let queueSupported = false;
  let background = $state.raw<BackgroundWorkState | null>(null);
  let refreshing = false;
  let disposed = false;
  let version = 0;
  function matchingDownload(job: TransferJob, item: AndroidDownloadsState["items"][number]) {
    return job.request.type === "download" && canonicalTransferUrl(item.url) === job.request.url && job.request.audioOnly === item.audioOnly && (item.audioOnly || job.request.quality === item.quality);
  }
  const visibleDownloads = $derived(background ? downloads.items.filter(item => item.status === "ready" || !background!.queue.jobs.some(job => job.status !== "ready" && matchingDownload(job, item))) : downloads.items);
  const matchingGroups = $derived(groupDownloads(visibleDownloads.filter(item => `${recordingCardData(cards, library, { url: item.url, title: item.title }).title} ${item.url}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))));
  /** Android lists downloads newest first; the default view also puts running work on top. */
  const groups = $derived(sort === "default" ? runningDownloadsFirst(matchingGroups, group => group.items.some(item => runningDownload(item.status))) : sortLibraryItems(matchingGroups, sort, group => recordingCardData(cards, library, { url: group.items[0]?.url, title: group.title }).title, russian, group => ({bytes:Math.max(...group.items.map(item => item.bytes ?? 0)) || undefined})));

  const pendingJobs = $derived(background?.queue.jobs.filter(job => job.request.type === "download" && job.status !== "ready") ?? []);
  const jobMedia = (job: TransferJob) => job.request.type === "download" ? mediaFor(job.request.url) : undefined;
  const savedIds = $derived(new Set(downloads.items.flatMap(item => { const mediaId = item.status === "ready" ? mediaFor(item.url) : undefined; return mediaId ? [mediaId] : []; })));
  /** A playlist with unfinished downloads is one card in the queue, together with its finished recordings. */
  const queuedPlaylists = $derived(new Map(query.trim() ? [] : groupDownloadRows(pendingJobs, memberships, jobMedia).flatMap(row => isDownloadGroup(row) ? [[row.playlist.id, new Set(row.playlist.mediaIds)] as const] : [])));
  const inQueueCard = (group: (typeof groups)[number]) => { const mediaId = mediaFor(group.items[0]?.url ?? ""); return !!mediaId && [...queuedPlaylists.values()].some(ids => ids.has(mediaId)); };
  const rows = $derived.by(() => { const shown = groups.filter(group => !inQueueCard(group)); return query.trim() ? shown : groupDownloadRows(shown, memberships, group => mediaFor(group.items[0]?.url ?? "")); });

  const bytes = (value: number) => value >= 1024 * 1024 ? `${(value / 1024 / 1024).toFixed(1)} MiB` : `${Math.round(value / 1024)} KiB`;
  const status = (value: string) => ({ queued: text("Queued", "В очереди"), waiting: text("Waiting", "Ожидание"), paused: text("Paused", "Пауза"), downloading: text("Downloading", "Загрузка"), finishing: text("Preparing file", "Подготовка файла"), cancelling: text("Cancelling", "Отмена"), cancelled: text("Cancelled", "Отменено"), interrupted: text("Interrupted", "Прервано"), ready: text("Available offline", "Доступно без сети"), failed: text("Failed", "Ошибка") })[value] ?? value;
  function downloadActions(item: AndroidDownload): RecordingCardAction[] {
    const actions: RecordingCardAction[] = [];
    if (item.status !== "ready") {
      const active = downloads.activeId === item.id;
      actions.push({
        label: active ? text("Cancel download", "Отменить загрузку") : text("Retry download", "Повторить загрузку"),
        path: active ? iconPaths.close : iconPaths.refresh,
        disabled: pending || (active ? item.status === "cancelling" : downloads.activeId !== null),
        run: () => action({type: active ? "cancel" : "retry", id:item.id}),
      });
    }
    if (item.cached && item.status === "ready") actions.push({ label: text("Keep on the device", "Оставить на устройстве"), path: iconPaths.download, disabled: pending, run: () => action({ type: "start", url: item.url, audioOnly: item.audioOnly, quality: 720 }) });
    if (downloads.managementSupported) {
      actions.push({
        label: item.favorite ? text("Remove from favorites", "Убрать из избранного") : text("Add to favorites", "В избранное"),
        path: iconPaths.star, disabled: pending, run: () => action({type:"favorite", id:item.id, value:!item.favorite}),
      });
      const protectedFile = item.id === downloads.playingId || (!!downloads.playingSourceId && item.sourceId === downloads.playingSourceId);
      actions.push({
        label: item.favorite ? text("Remove from favorites to delete the file", "Чтобы удалить файл, уберите из избранного") :
          protectedFile ? text("Open file is protected", "Открытый файл защищён") : item.status !== "ready" ? text("Remove from the list", "Убрать из списка") : item.cached ? text("Delete from the cache", "Удалить из кэша") : text("Move file to Trash", "Файл в корзину"),
        path: iconPaths.delete,
        disabled: pending || !removableDownloads([item], downloads.activeId, downloads.playingId, undefined, downloads.playingSourceId).length,
        run: () => action({ type: "files", action: item.status === "ready" && !item.cached ? "trash" : "purge", ids: [item.id] }),
      });
    }
    return actions;
  }
  const failure = (problem: unknown) => downloadFailureText(problem, russian);
  // A hidden panel still reads the list every 20 seconds, so cards show automatic downloads. A new recording or a finished copy of the open one is read at once.
  let refreshedAt = 0;
  async function refresh(initial = false) {
    if (disposed || refreshing || pending || (!initial && (!active && !working && Date.now() - refreshedAt < 20000 || document.visibilityState === "hidden"))) return;
    refreshing = true;
    refreshedAt = Date.now();
    const currentVersion = version;
    try {
      const state = await androidPlayer.getDownloads();
      const nextBackground = queueSupported ? await backgroundWork.state() : null;
      if (!disposed && currentVersion === version) { downloads = state; background = nextBackground; loaded = true; }
    } catch (cause) { if (!disposed && currentVersion === version) { error = failure(cause); failureRetry = retryRefresh; } }
    finally { refreshing = false; }
  }
  async function retryRefresh() { error = ""; await refresh(true); }
  const openCopy = $derived(`${playback?.currentId ?? ""} ${playback?.offline ?? false}`);
  $effect(() => { void openCopy; if (!preview) untrack(() => void refresh(true)); });
  $effect(() => { if (active && !preview) untrack(() => void refresh(true)); });
  /** notify: false leaves the error message to the caller. */
  async function queueAction(command: TransferUserCommand, notify = true) {
    if (pending) return;
    pending = true; error = ""; ++version;
    try {
      if (preview) { if (background) background = previewTransfer(background, command); }
      else { background = await backgroundWork.command({ type: "queue", command }); downloads = await androidPlayer.getDownloads(); }
    }
    catch (cause) { if (notify) { error = failure(cause); failureRetry = () => queueAction(command); } throw cause; }
    finally { pending = false; }
  }
  function queueTitle(job: TransferJob) { return downloads.items.find(item => matchingDownload(job, item))?.title ?? ""; }
  const issue = (code: string) => downloadIssue(code, russian);
  /** A download error names its recording, so the person knows which download failed. */
  const failedDownloadMessage = (title: string | undefined, message: string) => title ? `${text("Not downloaded", "Не скачано")}: «${title}». ${message}` : message;
  function queueIssue(job: TransferJob) {
    if (job.request.type !== "download") return undefined;
    return issue(downloads.items.find(item => matchingDownload(job, item))?.error ?? "");
  }
  const lastDownloadFailure = $derived.by(() => {
    if (!active) return undefined;
    const job = background?.queue.jobs.filter(item => item.origin === "manual" && item.request.type === "download" && item.status === "failed").sort((first, second) => second.updatedAt - first.updatedAt)[0];
    const title = job && downloads.items.find(item => matchingDownload(job, item))?.title;
    return job ? { id: job.id, message: failedDownloadMessage(title, queueIssue(job)!.message) } : undefined;
  });
  async function retryDownloadJob(id: string) {
    try { await queueAction({ type: "retry", id }); } catch { /* The download actions present the failed request. */ }
  }
  /** Reads the list at once after another panel added a download, so the icons do not wait for the next poll. */
  export function refreshDownloads() { return refresh(true); }
  export function canDownload() { return loaded && !pending && (!!background || downloads.activeId === null); }
  /** Unfinished downloads keep the state polled also when the Downloads page is hidden, so the progress banner stays current. */
  const unfinished = $derived(downloads.items.filter(item => !["ready", "failed", "cancelled", "interrupted", "waiting", "paused"].includes(item.status)));
  /** Work that changes by itself soon. A download that waits for the network does not need a read every second. */
  const working = $derived(unfinished.length > 0 || !background?.queue.paused && pendingJobs.some(job => ["running", "queued"].includes(job.status)));
  /** The playlist that is being written to the queue now, so the banner answers before the phone does. */
  let adding = $state.raw<{ title: string; count: number } | null>(null);
  export function downloadProgress(): DownloadProgress | undefined {
    // Automatic downloads that wait for Wi-Fi can wait for days, so they are only in the list and not in the banner.
    if (adding) return { state: "adding", title: adding.title, remaining: adding.count };
    const entries = background?.supported
      ? background.queue.paused ? [] : pendingJobs.flatMap(job => ["running", "queued", "waiting"].includes(job.status) && job.request.type === "download" && !(job.reason === "wifi" && job.origin === "auto") ? [{ status: job.status, url: job.request.url, title: queueTitle(job), percent: jobPercent(job) }] : [])
      : unfinished.map(item => ({ status: item.id === downloads.activeId ? "running" : item.status, url: item.url, title: item.title, percent: item.total > 0 ? item.percent : undefined }));
    const entry = entries.find(item => downloadWork(item.status) === "active") ?? entries.find(item => item.status === "queued") ?? entries[0];
    if (!entry) return undefined;
    const state = downloadWork(entry.status) === "active" ? "downloading" : entry.status === "waiting" ? "waiting" : "queued";
    return { state, title: recordingCardData(cards, library, { url: entry.url, title: entry.title }).title, remaining: entries.length, ...(state === "downloading" && entry.percent !== undefined ? { percent: Math.max(0, Math.min(100, Math.floor(entry.percent))) } : {}) };
  }
  function jobPercent(job: TransferJob) {
    const item = downloads.items.find(entry => matchingDownload(job, entry));
    return item && item.total > 0 ? item.percent : job.total > 0 ? job.bytes / job.total * 100 : undefined;
  }
  /** Adds every recording of a playlist that is not saved yet as one queue change. Downloads that stopped start again. */
  export async function enqueuePlaylist(playlistId: string, choice: DownloadChoice) {
    const playlist = library?.records.find(record => record.id === playlistId);
    if (playlist?.kind !== "playlist" || adding) return;
    if (!background?.supported) throw new Error("Update Shravanam to queue a playlist. / Обновите Shravanam, чтобы скачать плейлист.");
    const trashed = trashedRecordingIds(library);
    const urls = [...new Set(playlist.value.mediaIds.flatMap(mediaId => { const source = trashed.has(mediaId) ? undefined : cards.get(mediaId)?.sourceUrl, url = source && browserDownloadUrl(source); return url ? [url] : []; }))];
    if (!urls.length) throw new Error("No downloadable recordings in this playlist. / В плейлисте нет записей для скачивания.");
    const quality = choice.audioOnly ? 0 : choice.quality;
    const wanted = urls.filter(url => !downloads.items.some(item => item.status === "ready" && !item.cached && (browserDownloadUrl(item.url) ?? item.url) === url && item.audioOnly === choice.audioOnly && (choice.audioOnly || item.quality === quality)));
    if (!wanted.length) throw new Error("All recordings of this playlist are already in Downloads. / Все записи этого плейлиста уже скачаны.");
    const jobs = background.queue.jobs, finished = jobs.filter(job => ["ready", "cancelled"].includes(job.status));
    const known = new Map(jobs.flatMap(job => job.request.type === "download" && job.request.audioOnly === choice.audioOnly && job.request.quality === quality ? [[job.request.url, job] as const] : []));
    const fresh = wanted.filter(url => { const job = known.get(url); return !job || job.status === "ready"; });
    const clear = finished.length > 0 && jobs.length + fresh.length > transferQueueBounds.jobs;
    if (jobs.length - (clear ? finished.length : 0) + fresh.length > transferQueueBounds.jobs) throw new Error(`The queue holds up to ${transferQueueBounds.jobs} downloads. Wait for some of them to finish, then add this playlist. / В очереди помещается до ${transferQueueBounds.jobs} загрузок. Дождитесь завершения части из них и добавьте плейлист снова.`);
    const commands: Extract<TransferUserCommand, { type: "batch" }>["commands"] = clear ? [{ type: "clear-completed" }] : [];
    for (const url of wanted) {
      const job = known.get(url), left = job && clear && ["ready", "cancelled"].includes(job.status) ? undefined : job;
      if (left && ["failed", "interrupted", "cancelled"].includes(left.status)) commands.push({ type: "retry", id: left.id });
      else if (left?.status === "paused") commands.push({ type: "resume", id: left.id });
      else if (!left || left.status === "ready" || left.origin === "auto") {
        // A finished job whose file was deleted would block the same request.
        if (left?.status === "ready") commands.push({ type: "remove", id: left.id });
        commands.push({ type: "enqueue", request: { type: "download", url, audioOnly: choice.audioOnly, quality }, origin: "manual" });
      }
    }
    if (!commands.length) return;
    adding = { title: playlist.value.title, count: wanted.length };
    try {
      while (pending) await new Promise(resolve => setTimeout(resolve, 50));
      await queueAction({ type: "batch", commands }, false);
    } finally { adding = null; }
  }
  /** Size of the completed download of this web address, for recording cards whose library record has no file size. */
  /** Size, quality and bitrate of the ready download of a web address, for the file facts line of library cards. */
  export function readyFacts(url: string) {
    const key = browserDownloadUrl(url) ?? url;
    const item = downloads.items.find(entry => entry.status === "ready" && (browserDownloadUrl(entry.url) ?? entry.url) === key);
    return item ? { ...item, bytes: item.bytes ?? (item.downloaded || undefined) } : undefined;
  }
  /** Every known download and queued job for the transfer icons, or undefined before the first read. */
  export function transferItems(): TransferItem[] | undefined {
    if (!loaded) return undefined;
    const jobs = background?.queue.jobs.flatMap(job => job.request.type === "download" && job.status !== "ready" && !downloads.items.some(item => matchingDownload(job, item)) ? [{ url: job.request.url, status: job.status, ...(job.total > 0 ? { percent: job.bytes / job.total * 100 } : {}) }] : []) ?? [];
    return [...downloads.items.map(item => ({ url: item.url, status: item.status, cached: item.cached, ...(item.total > 0 ? { percent: item.percent } : {}) })), ...jobs];
  }
  export async function download(url: string, choice: DownloadChoice) {
    if (!canDownload()) return false;
    await action({ type: "start", url, ...choice });
    return !error;
  }

  export function trashedFiles(): TrashedFile[] { return downloads.trash ?? []; }
  /** Changes files for the Trash page, which shows a failure itself. */
  export async function changeFiles(change: FileAction, ids: string[]) {
    ++version;
    try { downloads = await androidPlayer.downloadCommand({ command: { type: "files", action: change, ids } }); }
    catch (cause) { throw new Error(failure(cause)); }
  }

  async function action(command: AndroidDownloadCommand) {
    if (pending) return;
    if (!validDownloadCommand(command)) { error = text("Check the download format and link.", "Проверьте формат загрузки и ссылку."); return; }
    pending = true;
    error = ""; failureRetry = undefined;
    ++version;
    try {
      if (!preview) downloads = await androidPlayer.downloadCommand({ command });
      else if (command.type === "auto-audio") downloads = { ...downloads, autoAudio: command.value };
      else if (command.type === "start" && background) background = previewTransfer(background, { type: "enqueue", request: { type: "download", url: command.url, audioOnly: command.audioOnly, quality: command.quality }, origin: "manual" });
      else if (command.type === "favorite") downloads = { ...downloads, items: downloads.items.map(item => item.id === command.id ? { ...item, favorite: command.value } : item) };
      else if (command.type === "files") downloads = { ...downloads, items: downloads.items.filter(item => !command.ids.includes(item.id)) };
    }
    catch (cause) { error = failure(cause); failureRetry = () => action(command); }
    finally { pending = false; }
  }
  async function open(id: string, audioOnly: boolean) {
    if (pending || preview) return;
    pending = true;
    error = "";
    ++version;
    try { const item = downloads.items.find(candidate => candidate.id === id), operation = playbackCardAction(playback, {url:item?.url}, library); if (operation !== "open" && onplaybackcommand) { await onplaybackcommand({type:"pause",value:operation === "pause"}); } else onplay(await androidPlayer.openDownload({ id, audioOnly })); }
    catch (cause) { error = failure(cause); failureRetry = () => open(id,audioOnly); }
    finally { pending = false; }
  }
  /** Play for a recording that is not downloaded yet: the saved part plays from this device, the rest comes from the network. */
  function playJob(job: TransferJob): RecordingCardAction | undefined {
    if (job.request.type !== "download" || !onplaybackcommand) return undefined;
    const { url } = job.request, operation = playbackCardAction(playback, { url }, library);
    const run = async () => {
      if (pending || preview) return;
      pending = true; error = "";
      try { await onplaybackcommand!(operation === "open" ? { type: "open-youtube", url, audioOnly: true } : { type: "pause", value: operation === "pause" }); }
      catch (cause) { error = failure(cause); failureRetry = run; }
      finally { pending = false; }
    };
    return { label: operation === "pause" ? text("Pause", "Пауза") : text("Play", "Воспроизвести"), path: iconPaths[operation === "pause" ? "pause" : "play"], disabled: preview || pending, run };
  }
  onMount(() => {
    if (preview) {
      ({ downloads, background } = previewDownloads());
      loaded = true;
      return;
    }
    void refresh(true);
    void backgroundWorkAvailable().then(available => { queueSupported = available; if (available && !disposed) void refresh(true); }).catch(cause => { error = failure(cause); });
    const timer = setInterval(() => void refresh(), 1000);
    const unsubscribe = onBackgroundWorkChanged(() => { if (active) void refresh(); });
    const visible = () => void refresh();
    document.addEventListener("visibilitychange", visible);
    return () => { disposed = true; ++version; clearInterval(timer); unsubscribe(); document.removeEventListener("visibilitychange", visible); };
  });
</script>

<section data-ui-owner="AndroidDownloads" aria-label={text("Offline YouTube downloads", "Офлайн-загрузки YouTube")}>

  {#if downloads.managementSupported && sourceUrl}
    <div class="management" bind:clientWidth={managementWidth}>

      {#if sourceUrl}<UiButton size="medium" label={text("Download current audio", "Скачать аудио текущей записи")} variant={compactManagement ? "icon" : "control"} type="button" disabled={pending || !background && downloads.activeId !== null} onclick={() => action({ type: "start", url: sourceUrl, audioOnly: true, quality: 720 })} path={iconPaths.download} text={compactManagement ? undefined : text("Current audio", "Текущее аудио")} />{/if}
    </div>
  {/if}

  {#if background?.supported}<TransferQueuePanel queue={background.queue} {russian} {library} {query} {cardView} {onread} {onedit} {onshare} oncommand={queueAction} titleFor={queueTitle} playFor={playJob} issueFor={job => queueIssue(job)?.label ?? ""} disabled={pending} {savedIds} percentFor={jobPercent} {onopenplaylist} {onsettings}>
    {#snippet savedMembers(playlistId)}{#each groups.filter(group => queuedPlaylists.get(playlistId)?.has(mediaFor(group.items[0]?.url ?? "") ?? "")) as group (group.sourceId)}{#each group.items as item (item.id)}{@render downloadCard(group, item)}{/each}{/each}{/snippet}
  </TransferQueuePanel>{/if}

  <ErrorNotice message={error} action={failureRetry ? {label:text("Retry", "Повторить"),run:failureRetry} : undefined} />
  {#if lastDownloadFailure}
    {@const capture = lastDownloadFailure}
    {#key capture.id}<ErrorNotice message={capture.message} action={{label:text("Retry", "Повторить"),run:() => retryDownloadJob(capture.id)}} />{/key}
  {/if}
  {#if !loaded && !error}<PageLoading label={text("Loading…", "Загрузка…")} />{/if}
  {#if loaded && !downloads.items.length}<p>{text("No downloads", "Загрузок пока нет")}</p>{/if}
  {#if background?.supported && rows.length}<DownloadGroupHead caption={text("Downloaded", "Загружено")} count={rows.flatMap(row => isDownloadGroup(row) ? row.rows : [row]).flatMap(group => group.items).filter(item => item.status === "ready").length} />{/if}
  <div class="download-cards">
  {#each rows as row (isDownloadGroup(row) ? row.key : row.sourceId)}
    {#if isDownloadGroup(row)}
      {@const mediaIds = row.rows.flatMap(group => mediaFor(group.items[0]?.url ?? "") ?? [])}
      <DownloadGroupCard playlist={row.playlist} parts={row.rows.map(group => { const item = group.items.find(entry => entry.status === "ready") ?? group.items[0]; return { work: downloadWork(item.status), percent: item.total > 0 ? item.percent : undefined }; })} {cards} {russian} view={cardView} disabled={pending}
        onplay={onplayplaylist ? () => onplayplaylist!(row.playlist.id, row.playlist.mediaIds.find(mediaId => mediaIds.includes(mediaId)) ?? row.playlist.mediaIds[0]) : undefined}
        actions={onopenplaylist ? [{ label: text("Open playlist", "Открыть плейлист"), path: iconPaths.playlist, run: () => onopenplaylist!(row.playlist.id) }] : []}>
        {#snippet members(limit)}{#each row.rows.slice(0, limit) as group (group.sourceId)}{#each group.items as item (item.id)}{@render downloadCard(group, item)}{/each}{/each}{/snippet}
      </DownloadGroupCard>
    {:else}{#each row.items as item (item.id)}{@render downloadCard(row, item)}{/each}{/if}
  {/each}
  </div>
</section>

{#snippet downloadCard(group: { title: string }, item: AndroidDownload)}{@const data = recordingCardData(cards, library, { url: item.url, title: group.title })}
    <div><RecordingCard data={{...data, video: !item.audioOnly}} transfer={downloadTransfer({ status: item.status, percent: item.total > 0 ? item.percent : undefined })} fileFacts={item.status === "ready" ? downloadFactsLabel({ ...item, bytes: item.bytes ?? item.downloaded }, russian) : undefined} view={cardView} {russian} {query} {onread}
      onqueue={onqueue && data.mediaId && item.status === "ready" ? afterCurrent => onqueue!([data.mediaId!], afterCurrent) : undefined} queueDisabled={pending}
      menuActions={downloadActions(item)}
      primary={item.status === "ready" ? {label:playbackCardAction(playback,{url:item.url},library) === "pause" ? text("Pause", "Пауза") : text("Play", "Воспроизвести"),path:iconPaths[playbackCardAction(playback,{url:item.url},library) === "pause" ? "pause" : "play"],disabled:preview || pending,run:() => open(item.id, item.audioOnly || playback?.audioOnly !== false)} : undefined}
      edit={onedit && data.mediaId ? {label:text("Edit recording", "Редактировать запись"),path:iconPaths.edit,disabled:pending,run:() => onedit?.(data.mediaId!)} : undefined}
      share={onshare && data.mediaId ? {label:text("Share texts and links", "Поделиться текстами и ссылками"),path:iconPaths.share,disabled:pending,run:() => onshare?.(data.mediaId!)} : undefined}>
      {#snippet footer()}{#if item.cached && item.status === "ready"}<span>{text("Temporarily in the cache", "Временно в кэше")}</span>{:else if item.status !== "ready"}<span aria-live="polite">{item.audioOnly ? text("Audio", "Аудио") : `≤${item.quality}p`} · {status(item.status)}{item.status === "downloading" && item.part > 0 ? ` · ${text("part", "часть")} ${item.part}${item.total > 0 ? `: ${item.percent}%` : ""}` : ""}</span>{/if}{/snippet}
      {#if item.status === "downloading"}<progress aria-label={text("Current part progress", "Прогресс текущей части")} max="100" value={item.total > 0 ? item.percent : undefined}></progress><small>{bytes(item.downloaded)}{item.total > 0 ? ` / ${bytes(item.total)}` : ""}{item.speed > 0 ? ` · ${bytes(item.speed)}/${text("s", "с")}` : ""}{item.eta > 0 ? ` · ${Math.ceil(item.eta / 60)} ${text("min left", "мин осталось")}` : ""}</small>{/if}
      {#if active && item.status === "failed" && item.error}<ErrorNotice message={failedDownloadMessage(group.title, issue(item.error).message)} action={{label:text("Retry", "Повторить"),run:() => action({type:"retry",id:item.id})}} />{/if}</RecordingCard>
    </div>
{/snippet}

<style>
  .management { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--app-space-1); margin-bottom: var(--app-space-2); }
  .download-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); align-items: start; gap: var(--app-space-2); }
  p, small { font-size: var(--ui-font-normal); line-height: 1.45; color: var(--karatala-color-text); }

  p { margin: var(--app-space-2) 0; }
  small { color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  progress { width: 100%; margin: var(--app-space-2) 0 var(--app-space-1); }
</style>
