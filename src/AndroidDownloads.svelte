<script lang="ts">
  import { localization } from "./localization";
  import type { LibraryView } from "./recording-card";
  import { sortLibraryItems, type LibrarySort } from "./library-sort";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { downloadFactsLabel } from "./download-facts";
  import RecordingCard from "./RecordingCard.svelte";
  import { recordingCards, recordingCardData, type RecordingCardAction } from "./recording-card";
  import type { Library } from "./data/model";
  import { iconPaths } from "./icon-paths";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  let pendingRemoval = $state<string>();
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { requestLibrary } from "./library-client";
  import { browserDownloadUrl, type DownloadChoice } from "./download-choice";
  import { downloadTransfer, type TransferItem } from "./recording-transfer";
  import { playbackCardAction } from "./playback-target";
  import { onMount } from "svelte";
  import { androidPlayer, type AndroidDownload, type AndroidDownloadsState, type AndroidDownloadCommand } from "./android-player";
  import type { PlaybackCommand, PlaybackState } from "./playback";
  import { downloadFailureText, downloadIssue, groupDownloads, removableDownloads, runningDownload, runningDownloadsFirst, validDownloadCommand } from "./offline-downloads";
  import TransferQueuePanel from "./TransferQueuePanel.svelte";
  import { previewDownloads, previewTransfer } from "./downloads-preview";
  import { backgroundWork, backgroundWorkAvailable, onBackgroundWorkChanged, type BackgroundWorkState } from "./background-client";
  import { canonicalTransferUrl, type TransferJob, type TransferUserCommand } from "./transfer-queue";

  let { preview = false, sort = "default", sourceUrl, active, onplay, library = null, playback, onplaybackcommand, query = "", cardView = "compact", onread, onedit, onshare, onqueue, onlibraryrefresh }: { preview?: boolean; onqueue?: (mediaIds: string[], afterCurrent: boolean) => Promise<unknown>; onlibraryrefresh?: () => Promise<unknown>; sort?: LibrarySort; query?: string; library?: Library | null; sourceUrl: string; active: boolean; onplay: (state: PlaybackState) => void; playback?: PlaybackState; onplaybackcommand?: (command: PlaybackCommand) => Promise<unknown>; cardView?: LibraryView; onread?: (mediaId: string, recordId?: string) => unknown; onedit?: (mediaId: string) => unknown; onshare?: (mediaId: string) => unknown } = $props();
  const cards = $derived(recordingCards(library));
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
    if (downloads.managementSupported) {
      actions.push({
        label: item.favorite ? text("Remove from favorites", "Убрать из избранного") : text("Add to favorites", "В избранное"),
        path: iconPaths.star, disabled: pending, run: () => action({type:"favorite", id:item.id, value:!item.favorite}),
      });
      const protectedFile = item.id === downloads.playingId || (!!downloads.playingSourceId && item.sourceId === downloads.playingSourceId);
      actions.push({
        label: item.favorite ? text("Remove from favorites to delete file", "Чтобы удалить файл, уберите из избранного") :
          protectedFile ? text("Open file is protected", "Открытый файл защищён") : text("Delete offline file", "Удалить офлайн-файл"),
        path: iconPaths.delete,
        disabled: pending || !removableDownloads([item], downloads.activeId, downloads.playingId, undefined, downloads.playingSourceId).length,
        run: () => remove(item.id),
      });
    }
    return actions;
  }
  const failure = (problem: unknown) => downloadFailureText(problem, russian);
  // A hidden panel still reads the list every five seconds, so cards show automatic downloads.
  let refreshedAt = 0;
  async function refresh(initial = false) {
    if (disposed || refreshing || pending || (!initial && (!active && !unfinished.length && Date.now() - refreshedAt < 5000 || document.visibilityState === "hidden"))) return;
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
  async function queueAction(command: TransferUserCommand) {
    if (pending) return;
    pending = true; error = ""; ++version;
    try {
      if (preview) { if (background) background = previewTransfer(background, command); }
      else { background = await backgroundWork.command({ type: "queue", command }); downloads = await androidPlayer.getDownloads(); }
    }
    catch (cause) { error = failure(cause); failureRetry = () => queueAction(command); throw cause; }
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
  const unfinished = $derived(downloads.items.filter(item => !["ready", "failed", "cancelled", "interrupted"].includes(item.status)));
  export function downloadProgress() {
    const item = unfinished.find(entry => entry.id === downloads.activeId) ?? unfinished[0];
    return item ? { count: unfinished.length, percent: Math.max(0, Math.min(100, Math.floor(item.percent))), title: recordingCardData(cards, library, { url: item.url, title: item.title }).title } : undefined;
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
    return [...downloads.items.map(item => ({ url: item.url, status: item.status, ...(item.total > 0 ? { percent: item.percent } : {}) })), ...jobs];
  }
  export async function download(url: string, choice: DownloadChoice) {
    if (!canDownload()) return false;
    await action({ type: "start", url, ...choice });
    return !error;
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
      else if (command.type === "remove") downloads = { ...downloads, items: downloads.items.filter(item => !command.ids.includes(item.id)) };
    }
    catch (cause) { error = failure(cause); if (command.type !== "remove") failureRetry = () => action(command); }
    finally { pending = false; }
  }
  function remove(id: string) {
    if (pending) return;
    const items = removableDownloads(downloads.items, downloads.activeId, downloads.playingId, [id], downloads.playingSourceId);
    if (items.length) pendingRemoval = id;
  }
  async function confirmRemoval() {
    if (pending || !pendingRemoval) return;
    await action({ type: "remove", ids: [pendingRemoval] });
    if (!error) pendingRemoval = undefined;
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

  {#if downloads.managementSupported}
    <div class="management" bind:clientWidth={managementWidth}>
      <UiCheckboxButton compact label={String(text("Save opened audio", "Сохранять аудио"))} checked={downloads.autoAudio ?? false} disabled={pending} onchange={checked => action({ type: "auto-audio", value: checked })} title={text("Save audio from opened YouTube links for fast seeking", "Сохранять аудио открываемых ссылок YouTube для быстрой перемотки")} />
      {#if sourceUrl}<UiButton label={text("Download current audio", "Скачать аудио текущей записи")} variant={compactManagement ? "icon" : "control"} type="button" disabled={pending || !background && downloads.activeId !== null} onclick={() => action({ type: "start", url: sourceUrl, audioOnly: true, quality: 720 })} path={iconPaths.download} text={compactManagement ? undefined : text("Current audio", "Текущее аудио")} />{/if}
    </div>
  {/if}

  {#if background?.supported}<TransferQueuePanel queue={background.queue} {russian} {library} {query} {cardView} {onread} {onedit} {onshare} oncommand={queueAction} titleFor={queueTitle} issueFor={job => queueIssue(job)?.label ?? ""} disabled={pending} />{/if}

  <ErrorNotice message={error} action={failureRetry ? {label:text("Retry", "Повторить"),run:failureRetry} : undefined} />
  {#if lastDownloadFailure}
    {@const capture = lastDownloadFailure}
    {#key capture.id}<ErrorNotice message={capture.message} action={{label:text("Retry", "Повторить"),run:() => retryDownloadJob(capture.id)}} />{/key}
  {/if}
  {#if loaded && !downloads.items.length}<p>{text("No downloads", "Загрузок пока нет")}</p>{/if}
  {#each groups as group (group.sourceId)}
  <ul class="download-cards">{#each group.items as item (item.id)}{@const data = recordingCardData(cards, library, { url: item.url, title: group.title })}
    <li><RecordingCard data={{...data, video: !item.audioOnly}} transfer={downloadTransfer({ status: item.status, percent: item.total > 0 ? item.percent : undefined })} fileFacts={item.status === "ready" ? downloadFactsLabel({ ...item, bytes: item.bytes ?? item.downloaded }, russian) : undefined} view={cardView} {russian} {query} {onread}
      onqueue={onqueue && data.mediaId && item.status === "ready" ? afterCurrent => onqueue!([data.mediaId!], afterCurrent) : undefined} queueDisabled={pending}
      menuActions={downloadActions(item)}
      primary={item.status === "ready" ? {label:playbackCardAction(playback,{url:item.url},library) === "pause" ? text("Pause", "Пауза") : text("Play", "Воспроизвести"),path:iconPaths[playbackCardAction(playback,{url:item.url},library) === "pause" ? "pause" : "play"],disabled:preview || pending || playback?.loading,run:() => open(item.id, item.audioOnly || playback?.audioOnly !== false)} : undefined}
      edit={onedit && data.mediaId ? {label:text("Edit recording", "Редактировать запись"),path:iconPaths.edit,disabled:pending,run:() => onedit?.(data.mediaId!)} : undefined}
      share={onshare && data.mediaId ? {label:text("Share texts and links", "Поделиться текстами и ссылками"),path:iconPaths.share,disabled:pending,run:() => onshare?.(data.mediaId!)} : undefined}>
      {#snippet footer()}{#if item.status !== "ready"}<span aria-live="polite">{item.audioOnly ? text("Audio", "Аудио") : `≤${item.quality}p`} · {status(item.status)}{item.status === "downloading" && item.part > 0 ? ` · ${text("part", "часть")} ${item.part}${item.total > 0 ? `: ${item.percent}%` : ""}` : ""}</span>{/if}{/snippet}
      {#if item.status === "downloading"}<progress aria-label={text("Current part progress", "Прогресс текущей части")} max="100" value={item.total > 0 ? item.percent : undefined}></progress><small>{bytes(item.downloaded)}{item.total > 0 ? ` / ${bytes(item.total)}` : ""}{item.speed > 0 ? ` · ${bytes(item.speed)}/${text("s", "с")}` : ""}{item.eta > 0 ? ` · ${Math.ceil(item.eta / 60)} ${text("min left", "мин осталось")}` : ""}</small>{/if}
      {#if active && item.status === "failed" && item.error}<ErrorNotice message={failedDownloadMessage(group.title, issue(item.error).message)} action={{label:text("Retry", "Повторить"),run:() => action({type:"retry",id:item.id})}} />{/if}</RecordingCard>
    </li>
  {/each}</ul>
  {/each}
</section>

{#if pendingRemoval}
  <UiModalDialog title={text("Delete offline file", "Удалить офлайн-файл")} layoutKey="offline-file-removal" onclose={() => { if (!pending) pendingRemoval = undefined; }}>
    <p>{text("Delete the offline file from this device? Positions, notes and bookmarks stay.", "Удалить офлайн-файл с устройства? Позиции, заметки и закладки останутся.")}</p>
    <ErrorNotice message={error} />
    {#snippet actions()}
      <UiButton tone="danger" label={text("Delete", "Удалить")} text={text("Delete", "Удалить")} disabled={pending} onclick={confirmRemoval} />
      <UiButton label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={pending} onclick={() => pendingRemoval = undefined} />
    {/snippet}
  </UiModalDialog>
{/if}

<style>
  .management { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
  .download-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 8px; }
  .download-cards + .download-cards { margin-top: 8px; }
  ul { list-style: none; padding: 0; margin: 0; }
  p, small { font-size: var(--ui-font-normal); line-height: 1.45; color: var(--ui-text); }

  p { margin: 8px 0; }
  small { color: var(--ui-text-muted); font-size: var(--ui-font-small); }
  progress { display: block; width: 100%; height: 5px; margin: 8px 0 4px; accent-color: var(--ui-accent); }
</style>
